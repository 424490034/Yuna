import type {
  FfmpegBinariesVerification,
  FfmpegVerificationStatus,
} from '../../node/ffmpegVerification';
import { verifyFfmpegEngineInstall } from '../ffmpegEngineVerify';

/** 构造校验结果 */
const createVerification = (
  status: FfmpegVerificationStatus,
): FfmpegBinariesVerification => ({
  status,
  message: status === 'failed' ? 'FFmpeg 校验失败：摘要不一致' : 'FFmpeg 校验结果',
  ffmpeg: null,
  ffprobe: null,
});

describe('FFmpeg 引擎安装后校验', () => {
  it('校验通过时不回滚', async () => {
    const removeEngine = jest.fn(async () => undefined);
    const outcome = await verifyFfmpegEngineInstall({
      removeEngine,
      resolveRuntime: () => ({
        ffmpegPath: '/data/ffmpeg',
        ffprobePath: '/data/ffprobe',
        available: true,
        source: 'filee-engine',
      }),
      verify: async () => createVerification('verified'),
    });

    expect(outcome.verification.status).toBe('verified');
    expect(outcome.rolledBack).toBe(false);
    expect(removeEngine).not.toHaveBeenCalled();
  });

  it('安装校验启用功能探测', async () => {
    const verify = jest.fn(async () => createVerification('unverified'));
    await verifyFfmpegEngineInstall({
      removeEngine: jest.fn(async () => undefined),
      resolveRuntime: () => ({
        ffmpegPath: '/data/ffmpeg',
        ffprobePath: '/data/ffprobe',
        available: true,
        source: 'filee-engine',
      }),
      verify,
    });

    expect(verify).toHaveBeenCalledWith(
      expect.objectContaining({ functionalProbe: true }),
    );
  });

  it('校验失败时移除安装产物', async () => {
    const removeEngine = jest.fn(async () => undefined);
    const outcome = await verifyFfmpegEngineInstall({
      removeEngine,
      resolveRuntime: () => ({
        ffmpegPath: '/data/ffmpeg',
        ffprobePath: '/data/ffprobe',
        available: true,
        source: 'filee-engine',
      }),
      verify: async () => createVerification('failed'),
    });

    expect(outcome.verification.status).toBe('failed');
    expect(outcome.rolledBack).toBe(true);
    expect(removeEngine).toHaveBeenCalledWith('ffmpeg');
  });

  it('回滚失败时保留明确原因', async () => {
    const outcome = await verifyFfmpegEngineInstall({
      removeEngine: async () => {
        throw new Error('引擎被占用');
      },
      resolveRuntime: () => ({
        ffmpegPath: '/data/ffmpeg',
        ffprobePath: '/data/ffprobe',
        available: true,
        source: 'filee-engine',
      }),
      verify: async () => createVerification('failed'),
    });

    expect(outcome.rolledBack).toBe(false);
    expect(outcome.rollbackError).toBe('引擎被占用');
  });
});
