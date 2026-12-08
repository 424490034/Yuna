/**
 * Edge 整段转码单测：每次执行前按当前解析结果设置 ffmpeg 路径。
 * @jest-environment node
 */

jest.mock('fluent-ffmpeg', () => {
  /** 事件处理器集合 */
  const handlers: Record<string, () => void> = {};
  /** 链式命令替身 */
  const command: Record<string, jest.Mock> = {};
  const chain = (): Record<string, jest.Mock> => command;
  command.audioFrequency = jest.fn(chain);
  command.audioChannels = jest.fn(chain);
  command.audioCodec = jest.fn(chain);
  command.format = jest.fn(chain);
  command.audioFilters = jest.fn(chain);
  command.setFfmpegPath = jest.fn(chain);
  command.on = jest.fn((event: string, handler: () => void) => {
    handlers[event] = handler;
    return command;
  });
  command.save = jest.fn(() => {
    Promise.resolve().then(() => handlers.end?.());
    return command;
  });
  const factory = jest.fn(chain);
  (factory as unknown as { command: Record<string, jest.Mock> }).command =
    command;
  return { __esModule: true, default: factory };
});

jest.mock('../../../../../node/ffmpeg', () => ({
  getFfmpegPath: jest.fn(() => ({
    ffmpegPath: '/resolved/ffmpeg.exe',
    ffprobePath: '/resolved/ffprobe.exe',
    ffmpegEnv: {},
    available: true,
  })),
}));

import ffmpeg from 'fluent-ffmpeg';

import { getFfmpegPath } from '../../../../../node/ffmpeg';
import { convertToWav } from '../edgeTranscode';

/** 取转码替身命令 */
function command(): Record<string, jest.Mock> {
  return (ffmpeg as unknown as { command: Record<string, jest.Mock> }).command;
}

describe('Edge 整段转码', () => {
  it('转码前按当前解析结果设置 ffmpeg 路径', async () => {
    await convertToWav('input.mp3', 'output.wav');

    expect(getFfmpegPath).toHaveBeenCalled();
    expect(command().setFfmpegPath).toHaveBeenCalledWith(
      '/resolved/ffmpeg.exe',
    );
    expect(ffmpeg).toHaveBeenCalledWith('input.mp3');
    expect(command().save).toHaveBeenCalledWith('output.wav');
  });

  it('音量小于 100 时应用 volume 滤镜', async () => {
    await convertToWav('input.mp3', 'output.wav', 60);
    expect(command().audioFilters).toHaveBeenCalledWith('volume=0.6');
  });
});
