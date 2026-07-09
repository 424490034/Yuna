/* eslint-disable no-console */
// info 视频更换音频
import ffmpeg from 'fluent-ffmpeg';
import path from 'path';
import { getFileName, isExistFolder, unlinkFile } from '../utils';
import { winNotification } from '../../ElectronNotification';
import { getAudioDuration } from './utils/audioInfo';
import { getVideoInfo } from './utils/videoInfo';
import { v4 as uuidV4 } from 'uuid';
import { audioCodecConfig } from './utils/audioCodec';
import { dynamicLogCreate } from '../../logger';

export type FFmpegVideoChangeAudioProps = {
  videoSrc: string;
  audioSrc: string;
  outputSrc: string;
  onProgress?: (percent: string, step: number) => void; // step 1 循环视频 step 2 合并音频  step 3 循环音频
  onOk?: (outputSrc: string) => void;
  onError?: () => void;
};

// info 音频时长大于视频时长合并函数
function audioMergeVideo({
  videoSrc,
  audioSrc,
  outputSrc,
  duration,
  onOk,
  onError,
  onProgress,
}: FFmpegVideoChangeAudioProps & {
  duration: number;
}) {
  const fileDir = path.dirname(videoSrc);
  const audioCodec = audioCodecConfig(audioSrc);
  const loopVideo = path.join(fileDir, `${uuidV4()}${path.extname(videoSrc)}`);
  const outputExt = audioCodec === 'flac' ? '.mkv' : '.mp4';
  const videoDir = path.dirname(outputSrc);
  const videoBaseName = path.basename(outputSrc, path.extname(outputSrc));
  const outputFile = path.join(videoDir, `${videoBaseName}${outputExt}`);
  const fileName = getFileName(videoSrc);

  const logger = dynamicLogCreate(`${fileName}_audioMerge`);

  ffmpeg()
    .input(videoSrc)
    .inputOptions(['-stream_loop -1'])
    .outputOptions(`-t ${duration}`)
    .outputOptions(['-c copy', '-an']) // 新增 -an 移除音频
    .output(loopVideo)
    .on('progress', (progress) => {
      logger.info<string | number>(progress.timemark, 1);
      onProgress?.(progress.timemark, 1);
    })
    .on('end', () => {
      ffmpeg()
        .input(loopVideo)
        .input(audioSrc)
        .audioCodec(audioCodec)
        // 删除 stream_loop 选项
        .outputOptions([
          `-t ${duration}`,
          '-c:v libx264',
          '-map 0:v', // 明确映射视频流
          '-map 1:a', // 明确映射音频流
          '-shortest',
        ])
        .on('progress', (progress) => {
          logger.info<string | number>(progress.timemark, 2);
          onProgress?.(progress.timemark, 2);
        })
        .on('end', () => {
          onOk?.(outputFile);
          unlinkFile(loopVideo);
        })
        .on('error', (err) => {
          logger.error<string | number>('Error:', err.message);
          unlinkFile(loopVideo);
          onError?.();
        })
        .save(outputFile);
    })
    .on('error', (err) => {
      logger.error<string | number>('Error:', err.message);
    })
    .run();
}

export const FFmpegVideoChangeAudio = async function (
  props: FFmpegVideoChangeAudioProps,
) {
  const { videoSrc, audioSrc } = props;
  // info 检查文件是否存在
  const isHaveVideo = await isExistFolder(videoSrc);

  const isHaveAudio = await isExistFolder(audioSrc);

  if (!isHaveVideo || !isHaveAudio) {
    winNotification({
      title: '文件检查失败',
      body: '传入文件路径无效',
    });
    return;
  }
  const audioDuration = await getAudioDuration(audioSrc);

  const { duration } = await getVideoInfo(videoSrc);

  if (audioDuration && duration) {
    // info 音频时长大于视频时长
    if (audioDuration >= duration) {
      audioMergeVideo({ ...props, duration: audioDuration });
    }
  } else {
    winNotification({
      title: '视频或音频时长获取失败',
      body: '未获取到时长',
    });
  }
};
