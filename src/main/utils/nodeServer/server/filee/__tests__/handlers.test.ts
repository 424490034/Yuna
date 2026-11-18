/**
 * nodeServer filee handler 层测试
 * 覆盖：入参校验、状态快照、任务提交/查询/取消的请求响应契约
 */

import * as handlers from '../index';
import { FILEE_VERSION } from '../../../../filee/types';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// info CliManager 依赖 electron 与网络，全部 mock
jest.mock('../../../../filee/CliManager', () => ({
  getFileeCliSnapshot: jest.fn(() => ({ status: 'not_installed' })),
  startFileeDownload: jest.fn(() => ({ status: 'downloading' })),
  cancelFileeDownload: jest.fn(),
  removeFileeCli: jest.fn(),
  resolveFileeCliPath: jest.fn(() => null),
}));
// info TaskManager 的 spawn 链路 mock 为内存态
jest.mock('../../../../filee/FileeTaskManager', () => ({
  getFileeTask: jest.fn(() => null),
  listFileeTasks: jest.fn(() => []),
  submitFileeConvert: jest.fn((input: { sources: string[]; target: string }) => ({
    taskId: 'ft_test_1',
    kind: 'convert',
    status: 'queued',
    sources: input.sources,
    target: input.target,
    results: [],
    createdAt: Date.now(),
  })),
  cancelFileeTask: jest.fn(() => true),
  submitFileeWatch: jest.fn(() => ({
    taskId: 'ft_watch_1',
    kind: 'watch',
    status: 'running',
    sources: ['D:/inbox'],
    target: 'pdf',
    results: [],
    createdAt: Date.now(),
  })),
  fileeTaskStatusText: jest.fn((s: string) => s),
}));
// info 设置与路径 mock，避免依赖 electron-store 与系统目录
jest.mock('../../../../filee/fileeSettings', () => ({
  getFileeSettings: jest.fn(() => ({ installDir: '' })),
  updateFileeSettings: jest.fn((patch: { installDir?: string }) => ({ installDir: patch.installDir ?? '' })),
  normalizeInstallDir: jest.fn((value: unknown) => (typeof value === 'string' ? value : '')),
  assertInstallDirUsable: jest.fn(),
}));
jest.mock('../../../../filee/paths', () => ({
  getFileeRootDir: jest.fn(() => '/tmp/filee'),
  getFileeDefaultRootDir: jest.fn(() => '/tmp/filee'),
  getFileeEngineDir: jest.fn(() => '/tmp/Filee/engines'),
  getFileeConfigDir: jest.fn(() => '/tmp/Filee'),
}));
jest.mock('../../../../filee/formats', () => ({
  listFileeFormats: jest.fn(async () => ({ source: 'builtin', formats: [] })),
}));
jest.mock('../../../../filee/EngineManager', () => ({
  getFileeEnginesSnapshot: jest.fn(async () => ({ engines: [] })),
  startFileeEngineInstall: jest.fn(),
  cancelFileeEngineInstall: jest.fn(() => true),
  removeFileeEngine: jest.fn(async () => undefined),
}));
// info 设置响应会按需读取格式化补全模型，此处只关心目录字段，桩为空选择避免拉入完整 IDE 会话闭包
jest.mock('../../../../aiRuntime/ide/chat/ideChatService', () => ({
  resolveIdeAuxiliaryModelSelection: jest.fn(() => null),
}));
// info electron shell 桩：记录在文件夹中显示调用
jest.mock('electron', () => ({
  shell: { showItemInFolder: jest.fn() },
  app: {
    getPath: jest.fn(() => '/tmp'),
    isPackaged: false,
    // bootstrapUserData 在非打包态会重定向 userData，桩需提供 setPath
    setPath: jest.fn(),
  },
}));

import { assertInstallDirUsable, updateFileeSettings } from '../../../../filee/fileeSettings';
import { listFileeFormats } from '../../../../filee/formats';
import {
  cancelFileeEngineInstall,
  removeFileeEngine,
  startFileeEngineInstall,
} from '../../../../filee/EngineManager';
import { shell } from 'electron';

const mockedUpdateSettings = updateFileeSettings as jest.MockedFunction<typeof updateFileeSettings>;
const mockedAssertUsable = assertInstallDirUsable as jest.MockedFunction<typeof assertInstallDirUsable>;
const mockedListFormats = listFileeFormats as jest.MockedFunction<typeof listFileeFormats>;
const mockedStartInstall = startFileeEngineInstall as jest.MockedFunction<typeof startFileeEngineInstall>;
const mockedCancelInstall = cancelFileeEngineInstall as jest.MockedFunction<typeof cancelFileeEngineInstall>;
const mockedRemoveEngine = removeFileeEngine as jest.MockedFunction<typeof removeFileeEngine>;
const mockedShowItem = shell.showItemInFolder as jest.MockedFunction<typeof shell.showItemInFolder>;

describe('filee nodeServer handlers', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('cliStatus 返回当前快照', async () => {
    const snap = await handlers.cliStatus();
    expect(snap.status).toBe('not_installed');
  });

  it('cliDownload 触发下载并返回 downloading', async () => {
    const snap = await handlers.cliDownload();
    expect(snap.status).toBe('downloading');
  });

  it('cliRemove 返回 removed 标记', async () => {
    const result = await handlers.cliRemove();
    expect(result.removed).toBe(true);
  });

  it('convert 入参合法时返回任务记录', async () => {
    const task = await handlers.convert({
      requestBody: { body: { sources: ['D:/a.png'], target: 'webp', quality: 80 } },
    });
    expect(task.taskId).toBe('ft_test_1');
    expect(task.status).toBe('queued');
    expect(task.sources).toEqual(['D:/a.png']);
  });

  it('convert sources 非法时抛错', async () => {
    await expect(
      handlers.convert({ requestBody: { body: { sources: 'not-array', target: 'webp' } } }),
    ).rejects.toThrow('sources');
  });

  it('convert target 缺失时抛错', async () => {
    await expect(
      handlers.convert({ requestBody: { body: { sources: ['D:/a.png'] } } }),
    ).rejects.toThrow('target');
  });

  it('taskStatus 任务不存在时抛错', async () => {
    await expect(
      handlers.taskStatus({ requestBody: { body: { taskId: 'ft_ghost' } } }),
    ).rejects.toThrow('task not found');
  });

  it('taskList 返回 tasks 数组（空列表）', async () => {
    const result = await handlers.taskList({ requestBody: { body: { limit: 5 } } });
    expect(result.tasks).toEqual([]);
  });

  it('taskCancel 返回取消标记', async () => {
    const result = await handlers.taskCancel({ requestBody: { body: { taskId: 'ft_test_1' } } });
    expect(result.cancelled).toBe(true);
  });

  it('watch 入参合法时返回常驻任务', async () => {
    const task = await handlers.watch({
      requestBody: { body: { folder: 'D:/inbox', target: 'pdf', moveOriginals: true } },
    });
    expect(task.taskId).toBe('ft_watch_1');
    expect(task.status).toBe('running');
  });

  it('watch folder 缺失时抛错', async () => {
    await expect(
      handlers.watch({ requestBody: { body: { target: 'pdf' } } }),
    ).rejects.toThrow('folder');
  });

  it('版本常量为 2.3.0（与实测 CLI 版本一致）', () => {
    expect(FILEE_VERSION).toBe('2.3.0');
  });

  it('settingsGet 返回运行时/引擎/配置目录', async () => {
    const result = await handlers.settingsGet();
    expect(result.installDir).toBe('/tmp/filee');
    expect(result.defaultInstallDir).toBe('/tmp/filee');
    expect(result.engineDir).toBe('/tmp/Filee/engines');
    expect(result.configDir).toBe('/tmp/Filee');
  });

  it('settingsSave 保存合法目录', async () => {
    const result = await handlers.settingsSave({
      requestBody: { body: { installDir: '/data/filee' } },
    });
    expect(mockedUpdateSettings).toHaveBeenCalledWith({ installDir: '/data/filee' });
    expect(mockedAssertUsable).toHaveBeenCalledWith('/data/filee');
    expect(result).toHaveProperty('installDir');
  });

  it('settingsSave 目录不可用时抛错且不落库', async () => {
    mockedAssertUsable.mockImplementationOnce(() => {
      throw new Error('不可写');
    });
    await expect(
      handlers.settingsSave({ requestBody: { body: { installDir: '/bad' } } }),
    ).rejects.toThrow('不可写');
    expect(mockedUpdateSettings).not.toHaveBeenCalled();
  });

  it('settingsSave 非字符串目录抛错', async () => {
    await expect(
      handlers.settingsSave({ requestBody: { body: { installDir: 123 } } }),
    ).rejects.toThrow('installDir');
    expect(mockedUpdateSettings).not.toHaveBeenCalled();
  });

  it('formats 透传源文件列表', async () => {
    await handlers.formats({ requestBody: { body: { sources: ['D:/a.png', 123, 'D:/b.bmp'] } } });
    expect(mockedListFormats).toHaveBeenCalledWith({ sources: ['D:/a.png', 'D:/b.bmp'] });
  });

  it('engines 返回引擎快照', async () => {
    const result = await handlers.engines();
    expect(result.engines).toEqual([]);
  });

  it('engineInstall 启动安装并返回快照', async () => {
    const result = await handlers.engineInstall({ requestBody: { body: { engineId: 'pandoc' } } });
    expect(mockedStartInstall).toHaveBeenCalledWith('pandoc');
    expect(result.engines).toEqual([]);
  });

  it('engineInstall 缺少 engineId 时抛错', async () => {
    await expect(handlers.engineInstall({ requestBody: { body: {} } })).rejects.toThrow('engineId');
  });

  it('engineCancel 调用取消并返回快照', async () => {
    const result = await handlers.engineCancel({ requestBody: { body: { engineId: 'pandoc' } } });
    expect(mockedCancelInstall).toHaveBeenCalledWith('pandoc');
    expect(result.engines).toEqual([]);
  });

  it('engineRemove 调用移除并返回快照', async () => {
    const result = await handlers.engineRemove({ requestBody: { body: { engineId: 'pandoc' } } });
    expect(mockedRemoveEngine).toHaveBeenCalledWith('pandoc');
    expect(result.engines).toEqual([]);
  });

  it('reveal 合法绝对路径时调用系统显示', async () => {
    const tmpFile = path.join(os.tmpdir(), `filee-reveal-${Date.now()}.txt`);
    fs.writeFileSync(tmpFile, 'x');
    try {
      const result = await handlers.reveal({ requestBody: { body: { filePath: tmpFile } } });
      expect(result.revealed).toBe(true);
      expect(mockedShowItem).toHaveBeenCalledWith(tmpFile);
    } finally {
      fs.rmSync(tmpFile, { force: true });
    }
  });

  it('reveal 相对路径抛错', async () => {
    await expect(
      handlers.reveal({ requestBody: { body: { filePath: 'relative.txt' } } }),
    ).rejects.toThrow('absolute');
  });

  it('reveal 文件不存在抛错', async () => {
    await expect(
      handlers.reveal({ requestBody: { body: { filePath: path.join(os.tmpdir(), 'filee-missing-xyz.txt') } } }),
    ).rejects.toThrow('file not found');
  });
});
