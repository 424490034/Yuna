/* eslint-disable no-console */
// info 图片+音频合成
import ffmpeg from 'fluent-ffmpeg';
import sharp from 'sharp';
import path from 'path';
import { getAudioDuration } from './utils/audioInfo';
import { winNotification } from '../../ElectronNotification';
import { getClosestResolution, getImageResolution } from './utils/imageInfo';
import { getFileName, isExistFolder, unlinkFile } from '../utils';
import { v4 as uuidV4 } from 'uuid';
import { dynamicLogCreate } from '../../logger';

export type FFmpegImageToVideoProps = {
  imageSrc: string;
  audioSrc: string;
  outputSrc: string;
  rate?: 30; // 帧率
  standard?: boolean; // 标准分辨率
  onProgress?: (percent: string) => void;
  onOk?: (outputSrc: string) => void;
  onError?: () => void;
};

export const FFmpegImageToVideo = async function ({
  imageSrc,
  audioSrc,
  outputSrc,
  onProgress,
  rate = 30,
  standard = false,
  onOk,
  onError,
}: FFmpegImageToVideoProps) {
  // info 检查文件是否存在
  const isHaveImage = await isExistFolder(imageSrc);

  const isHaveAudio = await isExistFolder(audioSrc);

  if (!isHaveImage || !isHaveAudio) {
    winNotification({
      title: '文件检查失败',
      body: '传入文件路径无效',
    });
    return;
  }
  const audioDuration = await getAudioDuration(audioSrc);

  const { width, height } = await getImageResolution(imageSrc);

  // info 进行音频循环
  const fileName = getFileName(outputSrc);

  const logger = dynamicLogCreate(`${fileName}_ImageToVideo`);

  if (
    audioDuration !== undefined &&
    width !== undefined &&
    height !== undefined
  ) {
    const { width: vWidth, height: vHeight } = getClosestResolution(width);
    const fileDir = path.dirname(imageSrc); // 获取输入文件夹路径
    const outputImage = path.join(
      fileDir,
      `${uuidV4()}${path.extname(imageSrc)}`,
    ); // 拼接成新的文件路径
    const videoWidth = standard ? 1920 : vWidth;
    const videoHeight = standard ? 1080 : vHeight;
    // 使用 sharp 调整图片尺寸
    sharp(imageSrc)
      .resize(videoWidth, videoHeight) // 目标分辨率
      .toFile(outputImage, (err) => {
        if (err) {
          logger.error<string | Error>('图像调整失败:', err);
          return;
        }
        ffmpeg()
          .input(outputImage)
          .loop() // 循环图片
          .input(audioSrc)
          .videoCodec('libx265')
          .audioCodec('aac')
          .audioBitrate('192k')
          .outputOptions(`-r ${rate}`) // 指定帧率为 30fps
          .outputOptions('-pix_fmt yuv420p') // 确保兼容性
          .outputOptions(`-t ${audioDuration}`) // 设置时长 音频总长度
          .outputOptions(`-vf scale=${videoWidth}:${videoHeight}`) // 设置分辨率
          .outputOptions('-shortest') // 以最短的输入流为准
          .outputOptions('-crf 18') // 设置高质量（范围 0-51，数值越小质量越高）
          .outputOptions('-preset slow') // 更高质量，编码速度较慢
          .outputOptions('-b:v 5M') // 设置比特率 5Mbps，越高质量越好，但文件也会变大

          .save(outputSrc)
          .on('progress', (progress) => {
            // 监听切片进度
            // eslint-disable-next-line no-console
            logger.info<string>(progress.timemark);
            onProgress?.(progress.timemark);
          })
          .on('end', () => {
            unlinkFile(outputImage);
            onOk?.(outputSrc);
            winNotification({
              title: '图片转视频完成',
              body: `处理完成: ${outputSrc}`,
            });
          })
          .on('error', (err) => {
            logger.error<Error>(err);
            unlinkFile(outputImage);
            onError?.();
            winNotification({
              title: '图片转视频失败',
              body: `发生错误: ${err}`,
            });
          });
      });
  } else {
    console.error('参数获取异常');
  }
};
