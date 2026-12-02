const setFfmpegPath = jest.fn();

jest.mock('fluent-ffmpeg', () => {
  const handlers = new Map<string, () => void>();
  const chain = {
    audioChannels: () => chain,
    audioFrequency: () => chain,
    audioCodec: () => chain,
    format: () => chain,
    output: () => chain,
    on: (event: string, handler: () => void) => {
      handlers.set(event, handler);
      return chain;
    },
    run: () => {
      handlers.get('end')?.();
    },
  };
  const factory = jest.fn(() => chain);
  Object.assign(factory, { setFfmpegPath });
  return { __esModule: true, default: factory };
});

jest.mock('../../../../node/ffmpeg', () => ({
  getFfmpegPath: () => ({
    ffmpegPath: 'D:/localModels/ffmpeg/bin/ffmpeg.exe',
  }),
}));

import { decodeToPcm } from '../localSttAudio';

describe('decodeToPcm ffmpeg', () => {
  it('使用解析到的本地 ffmpeg 路径', async () => {
    await decodeToPcm('in.wav', 'out.pcm');
    expect(setFfmpegPath).toHaveBeenCalledWith(
      'D:/localModels/ffmpeg/bin/ffmpeg.exe',
    );
  });
});
