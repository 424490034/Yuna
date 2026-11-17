import { resolveFfmpegRuntime } from '../../../../../node/ffmpegResolver';
import ffmpegStatus from '../ffmpegStatus';

jest.mock('../../../../../node/ffmpegResolver', () => ({
  resolveFfmpegRuntime: jest.fn(),
}));

/** 解析器 mock */
const mockedResolve = resolveFfmpegRuntime as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('FFmpeg 状态查询', () => {
  it('返回可用路径与来源', async () => {
    mockedResolve.mockReturnValue({
      available: true,
      source: 'filee-engine',
      ffmpegPath: '/data/ffmpeg',
      ffprobePath: '/data/ffprobe',
    });
    await expect(ffmpegStatus()).resolves.toEqual({
      available: true,
      source: 'filee-engine',
      ffmpegPath: '/data/ffmpeg',
      ffprobePath: '/data/ffprobe',
    });
  });

  it('未找到时返回空路径', async () => {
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
    });
  });
});
