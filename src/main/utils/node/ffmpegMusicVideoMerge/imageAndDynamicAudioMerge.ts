// info 图片+素材视频(上下)+音频合成
import ffmpeg from 'fluent-ffmpeg';
import { allFilesExist, getFileName, isExistFolder } from '../utils';
import { winNotification } from '../../ElectronNotification';
import { dynamicLogCreate } from '../../logger';
import { getAudioDuration } from './utils/audioInfo';

export type FFmpegImageAndDynamicAudioMergeProps = {
  imageSrc: string;
  videoSrc: string;
  audioSrc: string;
  outputSrc: string;
  onProgress?: (percent: string) => void;
  onOk?: (outputSrc: string) => void;
  onError?: () => void;
  size?: string;
};

export const ffmpegImageAndDynamicAudioMerge = async (
  props: FFmpegImageAndDynamicAudioMergeProps,
) => {
  const {
    videoSrc,
    audioSrc,
    imageSrc,
    outputSrc,
    onProgress,
    onError,
    onOk,
    size = '1920x1080',
  } = props;

  const isHave = allFilesExist([videoSrc, audioSrc, imageSrc]);

  if (!isHave) {
    winNotification({
      title: '文件检查失败',
      body: '传入文件路径无效',
    });
    return;
  }

  const fileName = getFileName(videoSrc);

  // info 日志
  const logger = dynamicLogCreate(`${fileName}_MergeImageDynamic`);

  // info 获取音频时长
  const audioDuration = await getAudioDuration(audioSrc);

  logger.info<number | string>('音频时长', audioDuration);

  // 创建FFmpeg命令
  const command = ffmpeg()
    // 输入配置
    .input(imageSrc)
    .inputOptions(['-loop 1', '-framerate 30']) // 图片循环
    .input(videoSrc)
    .inputOptions(['-stream_loop -1']) // 视频循环
    .input(audioSrc)

    // 滤镜处理
    .complexFilter([
      '[0:v]scale=1920:1080[bg]',
      '[1:v]colorkey=black:0.3:0.0,format=yuva420p[snow]',
      '[bg][snow]overlay=shortest=1[v]',
    ])
    .size(size) // 设置视频分辨率
    // 输出配置
    .outputOptions([
      '-map [v]', // 使用滤镜视频流
      '-map 2:a:0', // 使用第三个输入（音频）的首个音轨
      '-c:v libx264', // 视频编码
      `-s ${size}`,
      '-c:a aac', // 音频编码
      '-b:a 192k', // 音频比特率
      '-shortest', // 以音频时长为准
      '-preset fast',
      '-crf 18',
      '-pix_fmt yuv420p',
    ])
    .save(outputSrc);
  command.on('progress', (progress) => {
    logger.info<string | number>(progress.timemark);
    onProgress?.(progress.timemark);
  });
  // 完成处理
  command.on('end', async () => {
    try {
      // 验证输出文件
      await isExistFolder(outputSrc);
      logger.info<string>('生成文件成功', outputSrc);
      onOk?.(outputSrc);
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
