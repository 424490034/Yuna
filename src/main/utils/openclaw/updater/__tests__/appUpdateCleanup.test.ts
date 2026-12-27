/**
 * 应用更新下载中心安装包清理测试：安装成功清理、未安装保留与失败延后。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { app } from 'electron';

import { ensureDownloadCenterReady } from '../../../aiRuntime/downloadCenter/aria2Task';
import { getTaskSourceRegistry } from '../../../aria2/taskSourceRegistry';
import {
  cleanupInstalledUpdateInstaller,
  isInstalledVersion,
  recordPendingInstallerCleanup,
} from '../appUpdateCleanup';

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn(),
    getVersion: jest.fn(),
  },
}));

jest.mock('../../../aiRuntime/downloadCenter/aria2Task', () => ({
  ensureDownloadCenterReady: jest.fn(),
}));

jest.mock('../../../aria2/taskSourceRegistry', () => ({
  getTaskSourceRegistry: jest.fn(),
}));

/** 临时 userData 目录 */
let tempDir = '';
/** 下载中心目录 */
let downloadsDir = '';
/** 安装包路径 */
let installerPath = '';
/** 清理清单路径 */
let manifestPath = '';
/** 引擎替身 */
let mockEngine: { removeTaskResult: jest.Mock };
/** 来源登记表替身 */
let mockRegistry: { forget: jest.Mock };

beforeEach(() => {
  jest.clearAllMocks();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-update-cleanup-'));
  downloadsDir = path.join(tempDir, 'downloads');
  fs.mkdirSync(downloadsDir, { recursive: true });
  installerPath = path.join(downloadsDir, 'Yuna_Setup_1.2.3.exe');
  fs.writeFileSync(installerPath, 'installer');
  manifestPath = path.join(
    tempDir,
    'download-center',
    'app-update-cleanup.json',
  );
  (app.getPath as jest.Mock).mockReturnValue(tempDir);
  (app.getVersion as jest.Mock).mockReturnValue('1.2.3');
  mockEngine = { removeTaskResult: jest.fn(async () => 'OK') };
  mockRegistry = { forget: jest.fn() };
  (ensureDownloadCenterReady as jest.Mock).mockResolvedValue(mockEngine);
  (getTaskSourceRegistry as jest.Mock).mockReturnValue(mockRegistry);
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

/** 读取清理清单 */
function readManifestFile(): { entries: Array<Record<string, unknown>> } {
  return JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as {
    entries: Array<Record<string, unknown>>;
  };
}

describe('应用更新安装包清理', () => {
  it('登记安装包后在新版本启动时删除文件与下载中心任务结果', async () => {
    await recordPendingInstallerCleanup(
      [{ gid: 'gid-1', directory: downloadsDir, filePath: installerPath }],
      '1.2.3',
    );
    expect(readManifestFile().entries).toEqual([
      expect.objectContaining({
        version: '1.2.3',
        gid: 'gid-1',
        directory: downloadsDir,
        filePath: installerPath,
      }),
    ]);

    await cleanupInstalledUpdateInstaller();

    expect(fs.existsSync(installerPath)).toBe(false);
    expect(mockEngine.removeTaskResult).toHaveBeenCalledWith('gid-1');
    expect(mockRegistry.forget).toHaveBeenCalledWith('gid-1');
    expect(fs.existsSync(manifestPath)).toBe(false);
  });

  it('目标版本尚未安装时保留安装包与清理记录', async () => {
    await recordPendingInstallerCleanup(
      [{ gid: 'gid-1', directory: downloadsDir, filePath: installerPath }],
      '1.2.3',
    );
    (app.getVersion as jest.Mock).mockReturnValue('1.2.2');

    await cleanupInstalledUpdateInstaller();

    expect(fs.existsSync(installerPath)).toBe(true);
    expect(mockEngine.removeTaskResult).not.toHaveBeenCalled();
    expect(readManifestFile().entries).toHaveLength(1);
  });

  it('下载中心不可用时保留安装包等待下次启动清理', async () => {
    await recordPendingInstallerCleanup(
      [{ gid: 'gid-1', directory: downloadsDir, filePath: installerPath }],
      '1.2.3',
    );
    (ensureDownloadCenterReady as jest.Mock).mockRejectedValue(
      new Error('not ready'),
    );

    await cleanupInstalledUpdateInstaller();

    expect(fs.existsSync(installerPath)).toBe(true);
    expect(readManifestFile().entries).toHaveLength(1);
  });

  it('跳过文件不在登记目录直接子级的记录', async () => {
    const otherPath = path.join(tempDir, 'other.exe');
    fs.writeFileSync(otherPath, 'keep');
    fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        version: 1,
        entries: [
          {
            version: '1.2.3',
            gid: 'gid-bad',
            directory: downloadsDir,
            filePath: otherPath,
            createdAt: Date.now(),
          },
        ],
      }),
      'utf8',
    );

    await cleanupInstalledUpdateInstaller();

    expect(fs.existsSync(otherPath)).toBe(true);
    expect(mockEngine.removeTaskResult).not.toHaveBeenCalled();
    expect(fs.existsSync(manifestPath)).toBe(false);
  });

  it('按 semver 判断安装是否成功', () => {
    expect(isInstalledVersion('1.2.3', '1.2.3')).toBe(true);
    expect(isInstalledVersion('1.3.0', '1.2.3')).toBe(true);
    expect(isInstalledVersion('1.2.2', '1.2.3')).toBe(false);
    expect(isInstalledVersion('dev', '1.2.3')).toBe(false);
  });
});
