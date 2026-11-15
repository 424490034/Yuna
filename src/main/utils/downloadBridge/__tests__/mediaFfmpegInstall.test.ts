import type { FfmpegRuntime } from '../../node/ffmpegResolver';
import {
  installMediaFfmpeg,
  isMediaFfmpegInstallSupported,
} from '../mediaFfmpegInstall';

/**
 * 构造运行时状态
 * @param overrides 覆盖字段
 * @returns 运行时状态
 */
const createRuntime = (
  overrides: Partial<FfmpegRuntime> = {},
): FfmpegRuntime => ({
  ffmpegPath: null,
  ffprobePath: null,
  available: false,
  source: 'none',
  ...overrides,
});

describe('FFmpeg 安装', () => {
  it('平台支持矩阵', () => {
    expect(isMediaFfmpegInstallSupported('win32', 'x64')).toBe(true);
    expect(isMediaFfmpegInstallSupported('win32', 'arm64')).toBe(false);
    expect(isMediaFfmpegInstallSupported('darwin', 'arm64')).toBe(true);
    expect(isMediaFfmpegInstallSupported('linux', 'x64')).toBe(true);
    expect(isMediaFfmpegInstallSupported('aix', 'x64')).toBe(false);
  });

  it('已安装时直接返回且不触发安装', async () => {
    const startEngineInstall = jest.fn();
    const result = await installMediaFfmpeg({
      resolveRuntime: () =>
        createRuntime({
          available: true,
          source: 'system-path',
          ffmpegPath: '/usr/bin/ffmpeg',
          ffprobePath: '/usr/bin/ffprobe',
        }),
      startEngineInstall,
      platform: 'linux',
      arch: 'x64',
    });

    expect(result.available).toBe(true);
    expect(result.started).toBe(false);
    expect(startEngineInstall).not.toHaveBeenCalled();
  });

  it('平台不支持时明确报错', async () => {
    await expect(
      installMediaFfmpeg({
        resolveRuntime: () => createRuntime(),
        startEngineInstall: jest.fn(),
        platform: 'win32',
        arch: 'arm64',
      }),
    ).rejects.toThrow('当前平台不支持自动安装 FFmpeg');
  });

  it('安装启动失败时透出原因', async () => {
    await expect(
      installMediaFfmpeg({
        resolveRuntime: () => createRuntime(),
        startEngineInstall: () => {
          throw new Error('filee-cli 未安装');
        },
        platform: 'win32',
        arch: 'x64',
      }),
    ).rejects.toThrow('FFmpeg 自动安装启动失败：filee-cli 未安装');
  });

  it('启动后台安装后返回 started', async () => {
    const startEngineInstall = jest.fn(async () => undefined);
    const result = await installMediaFfmpeg({
      resolveRuntime: () => createRuntime(),
      startEngineInstall,
      platform: 'darwin',
      arch: 'arm64',
    });

    expect(startEngineInstall).toHaveBeenCalledWith('ffmpeg');
    expect(result.started).toBe(true);
    expect(result.available).toBe(false);
  });
});
