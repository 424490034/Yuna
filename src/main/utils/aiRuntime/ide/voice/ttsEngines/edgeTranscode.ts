/**
 * Edge 语音音频转码
 *
 * 每次转码都按当前解析结果设置 ffmpeg 路径，避免依赖启动时写入的全局单例；
 * 本地模型运行时在重启后才会被重新登记，按需解析可保证转码自愈。
 */

import ffmpeg from 'fluent-ffmpeg';

import { getFfmpegPath } from '../../../../node/ffmpeg';

/** ffmpeg 转 16kHz 单声道 wav（音量小于 100 时应用 volume 滤镜） */
export function convertToWav(
  inputPath: string,
  outputPath: string,
  volume?: number,
): Promise<void> {
  const { ffmpegPath } = getFfmpegPath();
  const command = ffmpeg(inputPath)
    .setFfmpegPath(ffmpegPath)
    .audioFrequency(16000)
    .audioChannels(1)
    .audioCodec('pcm_s16le')
    .format('wav');
  if (volume !== undefined && volume < 100) {
    command.audioFilters(`volume=${Math.max(0, volume) / 100}`);
  }
  return new Promise((resolve, reject) => {
    command
      .on('end', () => resolve())
      .on('error', (error) => reject(error))
      .save(outputPath);
  });
}
