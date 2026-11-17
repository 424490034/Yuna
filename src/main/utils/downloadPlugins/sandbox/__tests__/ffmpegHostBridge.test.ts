import type {
  DownloadPluginCapabilityName,
  DownloadPluginFfmpegApi,
} from '../../types';
import { createSandboxHostCall } from '../hostBridge';
import type { SandboxHostDependencies } from '../hostBridge';

/** 创建 FFmpeg 替身 */
const createFfmpeg = (): DownloadPluginFfmpegApi => ({
  get available(): boolean {
    return true;
  },
  get version(): string | undefined {
    return '6.0.1';
  },
  probe: jest.fn(async () => ({ durationMs: 0, streams: [] })),
  transcode: jest.fn(async () => ({ id: 'op-1' })),
  extractAudio: jest.fn(async () => ({ id: 'op-2' })),
  mergeStreams: jest.fn(async () => ({ id: 'op-3' })),
  generateThumbnail: jest.fn(async () => ({ id: 'op-4' })),
  status: jest.fn(() => ({ state: 'running' as const })),
  abort: jest.fn(() => true),
});

/** 创建宿主依赖 */
const createDependencies = (
  ffmpeg: DownloadPluginFfmpegApi,
): SandboxHostDependencies => ({
  appendLog: jest.fn(),
  getConfig: () => ({}),
  getStorage: () => ({}),
  setStorageItem: jest.fn(),
  deleteStorageItem: jest.fn(),
  getMetadata: () => ({}),
  setMetadataItem: jest.fn(),
  deleteMetadataItem: jest.fn(),
  notify: jest.fn(),
  appInfo: {
    name: 'Yuna',
    version: '1.0.0',
    platform: 'win32',
    locale: 'zh-CN',
  },
  translate: (key) => key,
  http: jest.fn(async () => ({
    status: 200,
    headers: {},
    body: '',
    truncated: false,
  })),
  ffmpeg,
});

/** 创建宿主调用 */
const createCall = (
  permissions: DownloadPluginCapabilityName[],
  dependencies: SandboxHostDependencies,
) =>
  createSandboxHostCall({
    pluginId: 'example.ffmpeg',
    permissions: new Set(permissions),
    writableMetadata: false,
    dependencies,
  });

describe('沙箱 FFmpeg 桥', () => {
  it('未授权时信息不可用且操作返回错误码', async () => {
    const ffmpeg = createFfmpeg();
    const call = createCall([], createDependencies(ffmpeg));
    await expect(call('ffmpeg.info', '{}')).resolves.toBe(
      '{"available":false}',
    );
    await expect(call('ffmpeg.probe', '{"path":"a.mp4"}')).rejects.toMatchObject(
      { code: 'plugin.capability.unavailable' },
    );
  });

  it('授权后转发探测、转码、状态与终止调用', async () => {
    const ffmpeg = createFfmpeg();
    const call = createCall(['ffmpeg'], createDependencies(ffmpeg));
    await expect(call('ffmpeg.info', '{}')).resolves.toBe(
      '{"available":true,"version":"6.0.1"}',
    );
    await call('ffmpeg.probe', '{"path":"a.mp4"}');
    expect(ffmpeg.probe).toHaveBeenCalledWith({ path: 'a.mp4' });

    await expect(
      call(
        'ffmpeg.transcode',
        '{"input":"a.mp4","output":"ffmpeg-tmp/o.mp4","videoCodec":"libx264","timeoutMs":1000}',
      ),
    ).resolves.toBe('{"id":"op-1"}');
    expect(ffmpeg.transcode).toHaveBeenCalledWith({
      input: 'a.mp4',
      output: 'ffmpeg-tmp/o.mp4',
      videoCodec: 'libx264',
      audioCodec: undefined,
      timeoutMs: 1000,
    });

    await expect(call('ffmpeg.status', '{"id":"op-1"}')).resolves.toContain(
      'running',
    );
    await expect(call('ffmpeg.abort', '{"id":"op-1"}')).resolves.toBe('true');
  });

  it('非法载荷由宿主校验拦截', async () => {
    const call = createCall(['ffmpeg'], createDependencies(createFfmpeg()));
    await expect(
      call('ffmpeg.transcode', '{"output":"ffmpeg-tmp/o.mp4"}'),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.invalid_argument' });
    await expect(
      call('ffmpeg.transcode', '{"input":"a.mp4","output":"o.mp4","timeoutMs":"1"}'),
    ).rejects.toMatchObject({ code: 'plugin.ffmpeg.invalid_argument' });
  });
});
