import ffmpeg from 'fluent-ffmpeg';
import path from 'path';
import {
  allFilesExist,
  getFileName,
  isExistFolder,
  unlinkFile,
} from '../utils';
import { winNotification } from '../../ElectronNotification';
import { dynamicLogCreate } from '../../logger';
import { getAudioDuration } from './utils/audioInfo';
import { v4 as uuidV4 } from 'uuid';
import { mergeSubtitle } from './mergeSubtitleSrc';
import { getVideoInfo } from './utils/videoInfo';

export type FFmpegBackgroundVideoAndDynamicMusicMergeProps = {
  backgroundSrc: string;
  videoSrc: string;
  audioSrc: string;
  outputSrc: string;
  subtitleSrc: string;
  isHard?: boolean; // 默认为 false
  onProgress?: (percent: string, step: number) => void; // step 0 合成视频 step 1 合成字幕
  onOk?: (outputSrc: string) => void;
  onError?: () => void;
};

export const ffmpegBackgroundVideoAndDynamicMusicMerge = async (
  props: FFmpegBackgroundVideoAndDynamicMusicMergeProps,
) => {
  const {
    backgroundSrc,
    videoSrc,
    audioSrc,
    outputSrc,
    onProgress,
    onError,
    onOk,
    subtitleSrc,
    isHard = true,
  } = props;

  // 检查传入文件是否存在
  const isHave = allFilesExist([backgroundSrc, videoSrc, audioSrc]);
  if (!isHave) {
    winNotification({
      title: '文件检查失败',
      body: '传入文件路径无效',
    });
    return;
  }

  const { width = 1920, height = 1080 } = await getVideoInfo(backgroundSrc);

  const fileName = getFileName(videoSrc);
  const logger = dynamicLogCreate(`${fileName}_MergeVideoDynamic`);

  // 获取音频时长
  const audioDuration = await getAudioDuration(audioSrc);
  logger.info<number | string>('音频时长', audioDuration);
  const fileDir = path.dirname(outputSrc);

  const temporaryVideo = path.join(
    fileDir,
    `${uuidV4()}${path.extname(outputSrc)}`,
  );

  // 创建FFmpeg命令
  const command = ffmpeg()
    // 输入配置：背景视频采用循环播放确保足够时长
    .input(backgroundSrc)
    .inputOptions(['-stream_loop -1'])
    // 素材视频，同样设置循环
    .input(videoSrc)
    .inputOptions(['-stream_loop -1'])
    // 音频输入
    .input(audioSrc)
    // 滤镜处理：将背景视频缩放，并对素材视频应用色键过滤，最后叠加合成
    .complexFilter([
      `[0:v]scale=${width}:${height}[bg]`,
      `[1:v]scale=${width}:${height},colorkey=black:0.3:0.0,format=yuva420p[snow]`,
      '[bg][snow]overlay=shortest=1[v]',
    ])
    // 输出配置：选择合成后的视频流和第三个输入（音频）的首个音轨
    .outputOptions([
      '-map [v]',
      '-map 2:a:0',
      '-c:v libx264',
      '-c:a aac',
      '-b:a 192k',
      '-shortest',
      '-preset fast',
      '-crf 18',
      '-pix_fmt yuv420p',
    ])
    .save(temporaryVideo);

  command.on('progress', (progress) => {
    logger.info<string | number>(progress.timemark, 0);
    onProgress?.(progress.timemark, 0);
  });

  // 完成处理
  command.on('end', async () => {
    try {
      await isExistFolder(temporaryVideo);
      logger.info<string>('合成文件成功', temporaryVideo);
      mergeSubtitle({
        videoSrc: temporaryVideo,
        subtitleSrc: subtitleSrc,
        outputSrc,
        isHard,
        logger,
        onProgress: (percent: string, step: number) => {
          logger.info<string | number>(percent, step);
          onProgress?.(percent, 1);
        },
        onOk: async () => {
          await isExistFolder(temporaryVideo);
          if (await isExistFolder(outputSrc)) {
            logger.info<string>('生成文件成功', outputSrc);
            onOk?.(outputSrc);
            if (await isExistFolder(temporaryVideo)) unlinkFile(temporaryVideo);
          } else {
            new Error('字幕合成失败');
          }
        },
        onError: async (err) => {
          if (await isExistFolder(temporaryVideo)) unlinkFile(temporaryVideo);

          logger.error<unknown>('处理失败', err);
          onError?.();
        },
      });
    } catch {
      logger.error<string>('文件生成失败', outputSrc);
      onError?.();
    }
  });

  // 错误处理
  command.on('error', (err) => {
    logger.error<Error | string>('处理失败', err);
    onError?.();
  });
};
