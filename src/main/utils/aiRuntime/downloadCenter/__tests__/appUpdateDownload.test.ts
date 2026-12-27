/**
 * 应用更新全量下载测试：下载中心任务、进度、暂停恢复、重试跟随与取消。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { notifyTaskSourceReplacement } from '../../../aria2/taskSourceEvents';
import { getTaskSourceRegistry } from '../../../aria2/taskSourceRegistry';
import {
  delay,
  ensureDownloadCenterReady,
  readTaskStatus,
  startAria2Task,
} from '../aria2Task';
import { downloadAppUpdateViaCenter } from '../appUpdateDownload';

jest.mock('../aria2Task', () => ({
  DownloadCenterUnavailableError: class DownloadCenterUnavailableError extends Error {},
  POLL_INTERVAL_MS: 10,
  delay: jest.fn(),
  ensureDownloadCenterReady: jest.fn(),
  readTaskStatus: jest.fn(),
  startAria2Task: jest.fn(),
}));

jest.mock('../../../aria2/taskSourceRegistry', () => ({
  getTaskSourceRegistry: jest.fn(),
}));

/** 模拟任务状态 */
interface MockTaskStatus {
  /** 状态 */
  status: string;
  /** 已下载字节 */
  loaded: number;
  /** 总字节 */
  total: number;
  /** 速度 */
  speed: number;
  /** 错误 */
  error?: string;
}

/** 测试目录 */
let tempDir = '';
/** 下载中心目录 */
let downloadsDir = '';
/** 原始安装包路径 */
let sourceFile = '';
/** electron-updater 临时文件路径 */
let destinationFile = '';
/** 下载地址 */
const updateUrl = 'https://example.com/releases/Yuna_Setup_1.2.3.exe';
/** 模拟引擎 */
let mockEngine: Record<string, jest.Mock>;

/** 状态读取 mock */
const mockReadTaskStatus = readTaskStatus as jest.Mock;
/** 任务创建 mock */
const mockStartTask = startAria2Task as jest.Mock;
/** 轮询等待 mock */
const mockDelay = delay as jest.Mock;
/** 引擎准备 mock */
const mockEnsureReady = ensureDownloadCenterReady as jest.Mock;
/** 来源登记表 mock */
const mockGetRegistry = getTaskSourceRegistry as jest.Mock;
/** 来源读取 mock */
const mockGetEntry = jest.fn();

/** 创建可按 gid 返回的读取实现 */
function statusReader(
  byGid: Record<string, MockTaskStatus | MockTaskStatus[] | null>,
): jest.Mock {
  const cursors: Record<string, number> = {};
  return jest.fn(async (_engine: unknown, gid: string) => {
    const value = byGid[gid];
    if (!value) return value ?? null;
    if (!Array.isArray(value)) return value;
    const index = Math.min(cursors[gid] ?? 0, value.length - 1);
    cursors[gid] = (cursors[gid] ?? 0) + 1;
    return value[index];
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-app-update-'));
  downloadsDir = path.join(tempDir, 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });
  sourceFile = path.join(downloadsDir, 'Yuna_Setup_1.2.3.exe');
  destinationFile = path.join(tempDir, 'temp-update.exe');
  fs.writeFileSync(sourceFile, 'installer-bytes');
  mockEngine = {
    getGlobalOption: jest.fn(async () => ({ dir: downloadsDir })),
    fetchDownloadingTaskList: jest.fn(async () => []),
    fetchStoppedTaskList: jest.fn(async () => []),
    fetchTaskItem: jest.fn(async () => ({ files: [{ path: sourceFile }] })),
  };
  mockEnsureReady.mockResolvedValue(mockEngine);
  mockStartTask.mockResolvedValue({ engine: mockEngine, gid: 'gid-new' });
  mockDelay.mockResolvedValue(undefined);
  mockGetEntry.mockReturnValue(undefined);
  mockGetRegistry.mockReturnValue({ getEntry: mockGetEntry });
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('downloadAppUpdateViaCenter', () => {
  it('按下载中心目录创建应用更新任务，上报进度并复制完成文件', async () => {
    mockReadTaskStatus.mockImplementation(
      statusReader({
        'gid-new': [
          { status: 'active', loaded: 2, total: 10, speed: 100 },
          { status: 'paused', loaded: 2, total: 10, speed: 0 },
          { status: 'active', loaded: 5, total: 10, speed: 200 },
          { status: 'complete', loaded: 10, total: 10, speed: 0 },
        ],
      }),
    );
    const progress: Array<{
      transferred: number;
      percent: number;
      bytesPerSecond: number;
    }> = [];
    const pausedProgress: Array<{
      transferred: number;
      bytesPerSecond: number;
    }> = [];

    const result = await downloadAppUpdateViaCenter({
      url: updateUrl,
      version: '1.2.3',
      destinationFile,
      headers: {
        Authorization: 'Bearer hidden',
        'X-Count': 2,
        'X-Multi': ['a', 'b'],
        'X-Ignored': null,
      },
      onProgress: (item) => progress.push(item),
      onPaused: (item) => pausedProgress.push(item),
    });

    expect(result).toEqual({
      gid: 'gid-new',
      directory: downloadsDir,
      filePath: sourceFile,
    });
    expect(mockStartTask).toHaveBeenCalledWith(
      expect.objectContaining({
        url: updateUrl,
        dir: downloadsDir,
        out: 'Yuna_Setup_1.2.3.exe',
        source: 'app.update',
        headers: {
          Authorization: 'Bearer hidden',
          'X-Count': '2',
          'X-Multi': 'a, b',
        },
        group: expect.objectContaining({
          kind: 'app-update',
          source: 'app.update',
          title: '应用更新 v1.2.3',
        }),
      }),
    );
    expect(fs.readFileSync(destinationFile, 'utf8')).toBe('installer-bytes');
    expect(progress[0]).toMatchObject({
      transferred: 2,
      percent: 20,
      bytesPerSecond: 100,
    });
    expect(pausedProgress).toEqual([
      expect.objectContaining({ transferred: 2, bytesPerSecond: 0 }),
    ]);
    expect(progress.at(-1)).toMatchObject({ transferred: 10, percent: 100 });
    expect(mockEngine.fetchTaskItem).toHaveBeenCalledWith({
      gid: 'gid-new',
      keys: ['files'],
    });
  });

  it('任务失败时上报错误并跟随下载中心重试后的新任务', async () => {
    // info 旧任务先失败，等待下载中心重试替换后再继续
    mockReadTaskStatus.mockImplementation(
      statusReader({
        'gid-new': {
          status: 'error',
          loaded: 1,
          total: 10,
          speed: 0,
          error: 'network failed',
        },
        'gid-retry': [
          { status: 'active', loaded: 3, total: 10, speed: 50 },
          { status: 'complete', loaded: 10, total: 10, speed: 0 },
        ],
      }),
    );
    let notified = false;
    mockDelay.mockImplementation(async () => {
      if (notified) return;
      notified = true;
      notifyTaskSourceReplacement({
        previousGid: 'gid-new',
        nextGid: 'gid-retry',
        source: 'app.update',
      });
    });
    const onTaskError = jest.fn();
    const progress: Array<{ transferred: number; percent: number }> = [];

    const result = await downloadAppUpdateViaCenter({
      url: updateUrl,
      version: '1.2.3',
      destinationFile,
      onTaskError,
      onProgress: (item) => progress.push(item),
    });

    expect(result.gid).toBe('gid-retry');
    expect(mockStartTask).toHaveBeenCalledTimes(1);
    expect(onTaskError).toHaveBeenCalledTimes(1);
    expect(onTaskError).toHaveBeenCalledWith('network failed');
    expect(progress).toContainEqual(
      expect.objectContaining({ transferred: 3, percent: 30 }),
    );
    expect(fs.readFileSync(destinationFile, 'utf8')).toBe('installer-bytes');
  });

  it('下载中心取消或移除任务时以错误结束', async () => {
    mockReadTaskStatus.mockImplementation(
      statusReader({
        'gid-new': [
          { status: 'active', loaded: 1, total: 10, speed: 0 },
          { status: 'removed', loaded: 1, total: 10, speed: 0 },
        ],
      }),
    );
    await expect(
      downloadAppUpdateViaCenter({
        url: updateUrl,
        version: '1.2.3',
        destinationFile,
      }),
    ).rejects.toThrow('下载中心任务已取消');
  });

  it('应用重启后复用同来源同地址的既有任务，并按实际改名文件复制', async () => {
    const renamedFile = path.join(downloadsDir, 'Yuna_Setup_1.2.3 (1).exe');
    fs.writeFileSync(renamedFile, 'renamed-installer');
    mockEngine.fetchDownloadingTaskList.mockResolvedValue([
      {
        gid: 'gid-old',
        status: 'waiting',
        files: [{ uris: [{ uri: updateUrl }] }],
      },
      {
        gid: 'gid-other',
        status: 'active',
        files: [{ uris: [{ uri: updateUrl }] }],
      },
    ]);
    mockEngine.fetchStoppedTaskList.mockResolvedValue([
      {
        gid: 'gid-done',
        status: 'complete',
        files: [{ uris: [{ uri: updateUrl }] }],
      },
    ]);
    mockGetEntry.mockImplementation((gid: string) =>
      gid === 'gid-old'
        ? { source: 'app.update', createdAt: 1 }
        : gid === 'gid-other'
          ? { source: 'ide.filee.engine', createdAt: 1 }
          : gid === 'gid-done'
            ? { source: 'app.update', createdAt: 1 }
            : undefined,
    );
    mockReadTaskStatus.mockImplementation(
      statusReader({
        'gid-old': { status: 'complete', loaded: 17, total: 17, speed: 0 },
      }),
    );
    mockEngine.fetchTaskItem.mockResolvedValue({
      files: [{ path: renamedFile }],
    });

    const result = await downloadAppUpdateViaCenter({
      url: updateUrl,
      version: '1.2.3',
      destinationFile,
    });

    expect(mockStartTask).not.toHaveBeenCalled();
    expect(result.filePath).toBe(renamedFile);
    expect(fs.readFileSync(destinationFile, 'utf8')).toBe('renamed-installer');
  });
});
