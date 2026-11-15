import type { PluginFsStorage } from '../../fsStorage/fsStorage';
import type { PluginFfmpegManager } from '../../ffmpeg';
import type {
  DownloadPluginCapabilityName,
  DownloadPluginFfmpegApi,
} from '../../types';
import {
  buildScriptHookScope,
  createScriptFfmpegCapability,
} from '../scriptFfmpeg';

/** 创建文件存储替身 */
const createStorage = (): PluginFsStorage =>
  ({
    exists: jest.fn(),
    stat: jest.fn(),
    read: jest.fn(),
    write: jest.fn(),
    delete: jest.fn(),
    rename: jest.fn(),
    mkdir: jest.fn(),
    list: jest.fn(),
    usage: jest.fn(),
  }) as unknown as PluginFsStorage;

/** 创建管理器替身 */
const createManager = (): {
  manager: PluginFfmpegManager;
  createSession: jest.Mock;
} => {
  const ffmpeg = {
    available: true,
    version: '6.0.1',
    probe: jest.fn(),
    transcode: jest.fn(),
    extractAudio: jest.fn(),
    mergeStreams: jest.fn(),
    generateThumbnail: jest.fn(),
    status: jest.fn(),
    abort: jest.fn(),
  } as unknown as DownloadPluginFfmpegApi;
  const createSession = jest.fn(() => ffmpeg);
  return {
    manager: { createSession } as unknown as PluginFfmpegManager,
    createSession,
  };
};

describe('脚本插件 FFmpeg 接线', () => {
  it('按生效权限创建会话', () => {
    const { manager, createSession } = createManager();
    const storage = createStorage();
    const base = {
      manager,
      pluginId: 'example.script',
      storage,
      storageRoot: '/tmp/fs',
      scope: { mode: 'command' as const },
    };
    const permissions: ReadonlySet<DownloadPluginCapabilityName> =
      new Set<DownloadPluginCapabilityName>(['ffmpeg']);
    expect(createScriptFfmpegCapability({ ...base, permissions })).toBeDefined();
    expect(createSession).toHaveBeenCalledWith({
      pluginId: 'example.script',
      storage,
      storageRoot: '/tmp/fs',
      scope: { mode: 'command' },
    });
    expect(
      createScriptFfmpegCapability({
        ...base,
        permissions: new Set<DownloadPluginCapabilityName>(['log']),
      }),
    ).toBeUndefined();
  });

  it('钩子内仅暴露任务文件', () => {
    expect(
      buildScriptHookScope('beforeCreate', {
        uris: ['https://example.com/a'],
      }),
    ).toEqual({ mode: 'hook', taskId: undefined, allowedInputPaths: [] });
    expect(
      buildScriptHookScope('afterComplete', {
        filePath: '/downloads/a.mp4',
        task: { gid: 'g1', filePath: '/downloads/a.mp4', dir: '/downloads' },
      }),
    ).toEqual({
      mode: 'hook',
      taskId: 'g1',
      allowedInputPaths: ['/downloads/a.mp4'],
    });
  });
});
