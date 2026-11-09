/* eslint-disable no-console */
import ffmpeg from 'fluent-ffmpeg';
import { applyFfmpegRuntimePaths } from './ffmpegRuntimeApply';
import path from 'path';
import { v4 as uuidV4 } from 'uuid';
import {
  FormatVideoSelectType,
  VideoTypes,
} from '../../../renderer/src/consts/video';
import { WALLPAPER_SCREENSHOT_PATH } from '../../config/folderAssets';
import { imageFormat } from '../nodeServer/utils/format/imageFormat';
import { isExistFolder, unlinkFile } from './utils';
import { ffmpegLogger } from '../logger';
import {
  startBrowserWindowProgress,
  stopBrowserWindowProgress,
  updateBrowserWindowProgress,
} from '../progress';
import { isNumber } from 'lodash';

type FluentFfmpegFormatProps = {
  filePath: string;
  exportPath: string;
  exportType: FormatVideoSelectType;
  onOk: () => void;
  onProgress: (percent: number) => void;
  onError: () => void;
  size?: string;
};

export function fluentFfmpegFormat(props: FluentFfmpegFormatProps) {
  // info 转码前刷新全局路径：兼容应用启动后才通过转换内核安装 ffmpeg 的场景
  applyFfmpegRuntimePaths();
  const { exportType } = props;

  const logicFunc = {
    [VideoTypes.M3u8]: videoToM3u8,
    [VideoTypes.Avi]: videoToAvi,
    [VideoTypes.Mp4]: videoToMp4,
    [VideoTypes.Flv]: videoToFlv,
    [VideoTypes.Mkv]: videoToMkv,
    [VideoTypes.Mp3]: videoToMp3,
    [VideoTypes.Wmv]: videoToWmv,
    [VideoTypes.Flac]: videoToFlac,
    [VideoTypes.Wav]: videoToWav,
  };

  const func = logicFunc[exportType];

  if (func) {
    func(props);
  } else {
    ffmpegLogger.info('no have func', exportType);
  }
}

function videoToWav({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
}: FluentFfmpegFormatProps) {
  let totalTime: number;
  ffmpeg(filePath)
    .toFormat('wav') // 输出视频格式
    .output(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToFlac({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
}: FluentFfmpegFormatProps) {
  ffmpegLogger.info('flac');

  let totalTime: number;
  ffmpeg(filePath)
    .outputFormat('flac') // 输出视频格式
    .output(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToMp3({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
}: FluentFfmpegFormatProps) {
  let totalTime: number;
  ffmpeg(filePath)
    .toFormat('mp3') // 输出视频格式
    .output(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToWmv({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
  size = '1920x1080',
}: FluentFfmpegFormatProps) {
  let totalTime: number;
  ffmpeg(filePath)
    .outputOptions('-c:v wmv2') // 指定视频编解码器为 WMV2
    .size(size) // 设置视频分辨率
    .output(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToMkv({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
  size = '1920x1080',
}: FluentFfmpegFormatProps) {
  let totalTime: number;
  ffmpeg(filePath)
    .outputOptions('-c:v libx264') // 指定视频编解码器
    .outputOptions('-c:a aac') // 指定音频编解码器
    .size(size) // 设置视频分辨率
    // .videoFilters('setpts=1/2*PTS') // 设置视频播放速度，例如：2倍速度 1倍速 / 需要调整的播放速度
    .output(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToFlv({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
  size = '1920x1080',
}: FluentFfmpegFormatProps) {
  let totalTime: number;
  ffmpeg(filePath)
    .outputOptions('-c:v libx264') // 指定视频编解码器为libx264
    .outputOptions('-c:a aac') // 指定音频编解码器为aac
    .outputOptions('-strict experimental') // 添加严格参数
    .size(size) // 设置视频分辨率
    .output(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToMp4({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
  size = '1920x1080',
}: FluentFfmpegFormatProps) {
  let totalTime: number;
  ffmpeg(filePath)
    .withVideoCodec('libx264')
    .withAudioCodec('aac')
    .size(size) // 设置视频分辨率
    .save(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToAvi({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
  size = '1920x1080',
}: FluentFfmpegFormatProps) {
  let totalTime: number;
  ffmpeg(filePath)
    .format('avi') // 输出视频格式
    .size(size) // 设置视频分辨率
    .output(exportPath)
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

function videoToM3u8({
  filePath,
  exportPath,
  onOk,
  onError,
  onProgress,
  size = '1920x1080',
}: FluentFfmpegFormatProps) {
  let totalTime: number;

  ffmpeg(filePath)
    .videoCodec('libx264') // 设置视频编解码器
    // .audioCodec('libfaac') // 设置 音频解码器
    .size(size) // 设置视频分辨率
    .format('hls') // 输出视频格式
    .outputOptions('-hls_list_size 0') //  -hls_list_size n:设置播放列表保存的最多条目，设置为0会保存有所片信息，默认值为5
    .outputOption('-hls_time 5') // -hls_time n: 设置每片的长度，默认值为2。单位为秒
    .output(exportPath) // 输出文件
    .on('start', () => {
      startBrowserWindowProgress();
    })
    .on('codecData', (data) => {
      // HERE YOU GET THE TOTAL TIME
      totalTime = parseInt(data.duration.replace(/:/g, ''));
    })
    .on('progress', (progress) => {
      // 监听切片进度
      const time = parseInt(progress.timemark.replace(/:/g, ''));
      const percent = (time / totalTime) * 100;
      ffmpegLogger.info(percent);
      if (isNumber(percent)) {
        updateBrowserWindowProgress(percent);
      }
      onProgress(percent);
    })
    .on('end', (res) => {
      // 监听结束
      ffmpegLogger.info('end', res);
      stopBrowserWindowProgress();
      onOk();
    })
    .on('error', (res) => {
      ffmpegLogger.info('error', res);
      stopBrowserWindowProgress();
      onError();
    })
    .run(); // 执行
}

export type VideoGetCoverReturn = {
  fileName: string;
  filePath: string;
};
// info 获取时间很长 使用imageCover函数
export function musicGetCover(
  filePath: string,
  folderPath = WALLPAPER_SCREENSHOT_PATH,
) {
  const name = uuidV4().replaceAll('-', '');
  // 定义文件名和路径
  const coverImage = `${name}.jpg`;

  return new Promise((resolve) => {
    applyFfmpegRuntimePaths();
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) {
        ffmpegLogger.error('Error with ffprobe:', err.message);
        resolve(undefined);
        return;
      }

      const streams = metadata.streams || [];
      const coverStream = streams.find(
        (stream) =>
          stream.codec_name === 'mjpeg' || stream.codec_type === 'video',
      );

      if (coverStream) {
        const coverPath = path.join(folderPath, coverImage);

        // 提取封面
        ffmpeg(filePath)
          .outputOptions('-frames:v 1')
          .output(coverPath)
          .on('end', () => resolve(coverPath))
          .on('error', (err) => {
            ffmpegLogger.error('Error extracting cover:', err.message);
            resolve(undefined);
          })
          .run();
      } else {
        resolve(undefined); // 没有封面
      }
    });
  });
}

export function videoGetInitCover(
  videoPath: string,
  size = '1920x1080',
  folderPath = WALLPAPER_SCREENSHOT_PATH,
): Promise<VideoGetCoverReturn> {
  const name = uuidV4().replaceAll('-', '');
  const coverImage = `${name}.jpeg`; // 定义封面图像的文件名

  return new Promise((resolve, reject) => {
    ffmpeg(videoPath)
      // 使用 videoFilters 提取关键帧（I-frame）
      .videoFilters('select=eq(pict_type\\,I)')
      // 设置输出文件的大小和帧率
      .outputOptions('-vsync', 'vfr')
      .outputOptions('-frames:v', '1')
      .size(size) // 设置输出图像的大小
      // 设置输出文件路径
      .output(path.join(folderPath, coverImage))
      .on('end', async () => {
        // 获取图像文件路径
        const pngImage = path.join(folderPath, coverImage);

        // 返回图像文件路径
        resolve({
          fileName: coverImage,
          filePath: pngImage,
        });
      })
      .on('error', (err) => {
        reject(err);
      })
      .run();
  });
}

// info 视频封面获取 - 需要先获取视频时长 响应慢
export function videoGetCover(
  videoPath: string,
  folderPath = WALLPAPER_SCREENSHOT_PATH,
  // timestamps = '15'
): Promise<VideoGetCoverReturn> {
  const name = uuidV4().replaceAll('-', '');
  // 定义文件名和路径
  const coverImage = `${name}.png`;

  return new Promise((resolve, reject) => {
    // 获取视频时长并在一半时长处抽帧
    applyFfmpegRuntimePaths();
    ffmpeg.ffprobe(videoPath, (err, metadata) => {
      if (err) {
        reject(`Error getting video metadata: ${err}`);
        return;
      }

      // 计算视频时长的一半 (单位: 秒)
      const halfDuration = metadata.format.duration
        ? metadata.format.duration / 2
        : 5;

      // 使用 fluent-ffmpeg 在视频时长一半处抽取一帧
      ffmpeg(videoPath)
        .screenshots({
          timestamps: [halfDuration],
          filename: coverImage,
          folder: folderPath, // 保存的文件夹路径
          size: '1920x1080', // 输出图像的尺寸，可根据需要调整
        })
        .on('end', async () => {
          // info 图片压缩 和格式转换
          const pngImage = path.join(folderPath, coverImage);
          const webpImage = path.join(folderPath, `${name}.webp`);

          await imageFormat(pngImage, webpImage);

          const isHave = await isExistFolder(pngImage);

          if (isHave) {
            unlinkFile(pngImage);
          }

          resolve({
            fileName: coverImage,
            filePath: webpImage,
          });
        })
        .on('error', (err) => {
          reject(err);
        });
    });
    // // 使用 fluent-ffmpeg 抽取视频的第5秒帧作为封面
    // ffmpeg(videoPath)
    //   .screenshots({
    //     timestamps: [timestamps],
    //     filename: coverImage,
    //     folder: WALLPAPER_SCREENSHOT_PATH,
    //     size: '1920x1080',
    //   })
    //   .on('end', () => {
    //     resolve({
    //       fileName: coverImage,
    //       filePath: `${WALLPAPER_SCREENSHOT_PATH}/${coverImage}`,
    //     });
    //   })
    //   .on('error', (err) => {
    //     reject(err);
    //   });
  });
}

type VideoGetGifFragment = {
  videoPath: string;
  startTime?: string;
  timestamps?: string;
};

// info 视频gif获取
export function videoGetGifFragment({
  videoPath,
  startTime = '00:00:10',
  timestamps = '5',
}: VideoGetGifFragment): Promise<VideoGetCoverReturn> {
  // 定义文件名和路径
  const gifImage = `${uuidV4().replaceAll('-', '')}.gif`;

  return new Promise((resolve, reject) => {
    // 使用 fluent-ffmpeg 提取指定时间区间并转换为 GIF
    ffmpeg(videoPath)
      .setStartTime(startTime)
      .setDuration(timestamps)
      .output(`${WALLPAPER_SCREENSHOT_PATH}/${gifImage}`)
      .withOutputFormat('gif')
      .on('end', () => {
        resolve({
          fileName: gifImage,
          filePath: `${WALLPAPER_SCREENSHOT_PATH}/${gifImage}`,
        });
      })
      .on('error', (err) => {
        reject(err);
      })
      .run();
  });
}
