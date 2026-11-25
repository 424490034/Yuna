import type { FfmpegRuntime } from '../../node/ffmpegResolver';
import type {
  FfmpegBinariesVerification,
  FfmpegVerificationStatus,
} from '../../node/ffmpegVerification';
import {
  installMediaFfmpeg,
  isMediaFfmpegInstallSupported,
} from '../mediaFfmpegInstall';

/**
 * 构造校验结果
 * @param status 校验状态
 * @returns 校验结果
 */
const createVerification = (
  status: FfmpegVerificationStatus,
): FfmpegBinariesVerification => ({
  status,
  message:
    status === 'failed'
      ? 'FFmpeg 校验失败：SHA-256 与发布摘要不一致'
      : status === 'verified'
        ? 'FFmpeg 校验通过（SHA-256）'
        : 'FFmpeg 未提供发布摘要或签名，未执行完整性校验',
  ffmpeg: null,
  ffprobe: null,
});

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
      verifyRuntime: async () => createVerification('unverified'),
      platform: 'linux',
      arch: 'x64',
    });

    expect(result.available).toBe(true);
    expect(result.started).toBe(false);
    expect(result.verification?.status).toBe('unverified');
    expect(startEngineInstall).not.toHaveBeenCalled();
  });

  it('已安装时校验启用功能探测', async () => {
    const verifyRuntime = jest.fn(async () => createVerification('unverified'));
    await installMediaFfmpeg({
      resolveRuntime: () =>
        createRuntime({
          available: true,
          source: 'system-path',
          ffmpegPath: '/usr/bin/ffmpeg',
          ffprobePath: '/usr/bin/ffprobe',
        }),
      startEngineInstall: jest.fn(),
      verifyRuntime,
      platform: 'linux',
      arch: 'x64',
    });

    expect(verifyRuntime).toHaveBeenCalledWith(
      expect.objectContaining({ functionalProbe: true }),
    );
  });

  it('已安装且校验通过时明确返回', async () => {
    const result = await installMediaFfmpeg({
      resolveRuntime: () =>
        createRuntime({
          available: true,
          source: 'env',
          ffmpegPath: '/opt/ffmpeg',
          ffprobePath: '/opt/ffprobe',
        }),
      startEngineInstall: jest.fn(),
      verifyRuntime: async () => createVerification('verified'),
      platform: 'linux',
      arch: 'x64',
    });

    expect(result.available).toBe(true);
    expect(result.message).toContain('校验通过');
    expect(result.verification?.status).toBe('verified');
  });

  it('已安装但校验失败时明确报错且不删除用户文件', async () => {
    const removeEngine = jest.fn(async () => undefined);

    await expect(
      installMediaFfmpeg({
        resolveRuntime: () =>
          createRuntime({
            available: true,
            source: 'system-path',
            ffmpegPath: '/usr/bin/ffmpeg',
            ffprobePath: '/usr/bin/ffprobe',
          }),
        startEngineInstall: jest.fn(),
        verifyRuntime: async () => createVerification('failed'),
        removeEngine,
        platform: 'linux',
        arch: 'x64',
      }),
    ).rejects.toThrow('FFmpeg 校验失败');
    expect(removeEngine).not.toHaveBeenCalled();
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
    expect(result.verification).toBeNull();
  });

  it('安装同步完成后校验失败会回滚并报错', async () => {
    const removeEngine = jest.fn(async () => undefined);
    const runtimes = [
      createRuntime(),
      createRuntime({
        available: true,
        source: 'filee-engine',
        ffmpegPath: '/data/ffmpeg',
        ffprobePath: '/data/ffprobe',
      }),
    ];

    await expect(
      installMediaFfmpeg({
        resolveRuntime: () => runtimes.shift() ?? createRuntime(),
        startEngineInstall: jest.fn(async () => undefined),
        removeEngine,
        verifyRuntime: async () => createVerification('failed'),
        platform: 'linux',
        arch: 'x64',
      }),
    ).rejects.toThrow('已回滚安装');
    expect(removeEngine).toHaveBeenCalledWith('ffmpeg');
  });

  it('安装同步完成但未配置摘要时不声称已校验', async () => {
    const runtimes = [
      createRuntime(),
      createRuntime({
        available: true,
        source: 'filee-engine',
        ffmpegPath: '/data/ffmpeg',
        ffprobePath: '/data/ffprobe',
      }),
    ];
    const result = await installMediaFfmpeg({
      resolveRuntime: () => runtimes.shift() ?? createRuntime(),
      startEngineInstall: jest.fn(async () => undefined),
      verifyRuntime: async () => createVerification('unverified'),
      platform: 'linux',
      arch: 'x64',
    });

    expect(result.available).toBe(true);
    expect(result.verification?.status).toBe('unverified');
    expect(result.message).toContain('未校验');
    expect(result.message).not.toContain('校验通过');
  });
});
