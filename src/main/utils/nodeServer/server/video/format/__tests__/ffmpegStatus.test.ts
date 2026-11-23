import { resolveFfmpegRuntime } from '../../../../../node/ffmpegResolver';
import { verifyFfmpegBinaries } from '../../../../../node/ffmpegVerification';
import ffmpegStatus from '../ffmpegStatus';

jest.mock('../../../../../node/ffmpegResolver', () => ({
  resolveFfmpegRuntime: jest.fn(),
}));

jest.mock('../../../../../node/ffmpegVerification', () => ({
  verifyFfmpegBinaries: jest.fn(),
}));

/** 解析器 mock */
const mockedResolve = resolveFfmpegRuntime as jest.Mock;

/** 校验器 mock */
const mockedVerify = verifyFfmpegBinaries as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('FFmpeg 状态查询', () => {
  it('返回可用路径、来源与校验状态', async () => {
    mockedResolve.mockReturnValue({
      available: true,
      source: 'filee-engine',
      ffmpegPath: '/data/ffmpeg',
      ffprobePath: '/data/ffprobe',
    });
    mockedVerify.mockResolvedValue({
      status: 'verified',
      message: 'FFmpeg 校验通过（SHA-256）',
      ffmpeg: null,
      ffprobe: null,
    });
    await expect(ffmpegStatus()).resolves.toEqual({
      available: true,
      source: 'filee-engine',
      ffmpegPath: '/data/ffmpeg',
      ffprobePath: '/data/ffprobe',
      verification: {
        status: 'verified',
        message: 'FFmpeg 校验通过（SHA-256）',
        ffmpeg: null,
        ffprobe: null,
      },
      installError: null,
    });
  });

  it('未找到时返回空路径且不执行校验', async () => {
    mockedResolve.mockReturnValue({
      available: false,
      source: 'none',
      ffmpegPath: null,
      ffprobePath: null,
    });
    await expect(ffmpegStatus()).resolves.toEqual({
      available: false,
      source: 'none',
      ffmpegPath: null,
      ffprobePath: null,
      verification: null,
      installError: null,
    });
    expect(mockedVerify).not.toHaveBeenCalled();
  });
});
