/* eslint-disable no-console */
import ffmpeg from 'fluent-ffmpeg';
import fs from 'fs';
import { v4 as uuidV4 } from 'uuid';
import { MERGE_VIDEO_PATH } from '../../config/folderAssets';
import path from 'path';
import { deleteFolderRecursive, isExistFolder, mkdirFolder } from './utils';
import { videoFpsGet } from './videoFpsGet';
import { ffmpegLogger } from '../logger';

const tempDirPath = `${path.join(MERGE_VIDEO_PATH, `tempDir`)}`;

function getVideoDuration(filePath: string) {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) {
        return reject(err);
      }
      const duration = metadata.format.duration;
      resolve(duration);
    });
  });
}

async function getTotalDuration(filePaths: string[]) {
  let totalDuration = 0;
  for (const filePath of filePaths) {
    try {
      const duration = (await getVideoDuration(filePath)) as number;
      totalDuration += duration;
    } catch (error) {
      console.error(`Error getting duration for ${filePath}:`, error);
    }
  }
  return totalDuration;
}

function timeStringToSeconds(timeStr: string) {
  const [hours, minutes, seconds = '00'] = timeStr.split(':');
  const [sec, milliseconds] = seconds.split('.');

  const totalSeconds =
    parseInt(hours, 10) * 3600 +
    parseInt(minutes, 10) * 60 +
    parseInt(sec, 10) +
    parseInt(milliseconds, 10) / 100;

  return totalSeconds;
}

type VideoGetCoverReturn = {
  fileName: string;
  filePath: string;
};

type VideoStep = {
  step: number;
  sumStep: number;
};

type VideoMergeFragmentProps = {
  filePath: string[];
  fileOutputPath?: string;
  onOk?: (data: VideoGetCoverReturn) => void;
  onProgress?: (percent: number, step: VideoStep) => void;
  onError?: (err: string) => void;
  size?: string;
};

export async function videoMergeFragment({
  filePath,
  onOk,
  onError,
  onProgress,
  formatDirPath,
  fileOutputPath,
  videoStep,
}: VideoMergeFragmentProps & {
  formatDirPath: string;
  videoStep: VideoStep;
}): Promise<VideoGetCoverReturn> {
  // info 定义文件名和路径
  const mergeVideoName = `${uuidV4().replaceAll('-', '')}.mp4`;

  // info 输出视频文件路径
  const outputVideoPath =
    fileOutputPath || path.join(MERGE_VIDEO_PATH, `${mergeVideoName}`);

  // 创建文件列表文本
  const fileListPath = path.join(
    tempDirPath,
    `${uuidV4().replaceAll('-', '')}.txt`,
  );

  const fileListContent = filePath
    .reverse()
    .map((filePath) => `file '${filePath}'`)
    .join('\n');

  const sumTotal = await getTotalDuration(filePath);

  // 写入文件列表到文件
  await fs.writeFileSync(fileListPath, fileListContent, 'utf8');

  return new Promise((resolve, reject) => {
    // 使用 fluent-ffmpeg 合并视频
    ffmpeg()
      .input(fileListPath)
      .inputOptions('-f concat') // 设置输入格式为 concat
      .inputOptions('-safe 0') // 设置安全模式为 0
      .outputOptions('-c copy') // 直接拷贝编码
      .output(outputVideoPath)
      .on('progress', (progress) => {
        const time = timeStringToSeconds(progress.timemark);

        const progressTime = (+(+time / +sumTotal).toFixed(3) * 100).toFixed(2);

        ffmpegLogger.info(
          `Processing: ${progressTime}%,progress.timemark:${progress.timemark}`,
        );
        onProgress?.(+progressTime >= 100 ? 100 : +progressTime, videoStep);
      })
      .on('end', () => {
        onProgress?.(100, videoStep);
        // 删除临时文件
        fs.unlinkSync(fileListPath);
        deleteFolderRecursive(formatDirPath);
        ffmpegLogger.info(`end`, outputVideoPath);
        onOk?.({
          fileName: mergeVideoName,
          filePath: outputVideoPath,
        });
        resolve({
          fileName: mergeVideoName,
          filePath: outputVideoPath,
        });
      })
      .on('error', (err) => {
        onError?.(err as unknown as string);
        ffmpegLogger.info(err);
        // 删除临时文件
        fs.unlinkSync(fileListPath);
        deleteFolderRecursive(formatDirPath);
        reject(`视频合并时出错: ${err}`);
      })
      .run();
  });
}

type RecodeAndResizeVideoProps = {
  inputPath: string;
  outputPath: string;
  onProgress: (percent: number) => void;
  fps: number;
};

// info 视频统一格式
function recodeAndResizeVideo({
  inputPath,
  outputPath,
  onProgress,
  fps,
}: RecodeAndResizeVideoProps) {
  let totalTime: number;
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .audioFrequency(44100) // 设置音频采样率
      .audioChannels(2) // 设置音频通道
      .videoCodec('libx264') // 设置视频编码器
      .videoBitrate('1000k') // 可选：设置视频比特率
      .size('1920x1080') // 设置分辨率
      .fps(fps || 30) // 设置帧率
      .audioCodec('aac') // 设置音频编码器
      .outputOptions('-preset fast') // 设置编码速度预设
      .output(outputPath) // 输出文件
      .on('end', () => {
        onProgress?.(100);
        resolve(outputPath);
      })
      .on('error', (err) => reject(err))
      .on('codecData', (data) => {
        // HERE YOU GET THE TOTAL TIME
        totalTime = parseInt(data.duration.replace(/:/g, ''));
      })
      .on('progress', (progress) => {
        // 监听切片进度
        const time = parseInt(progress.timemark.replace(/:/g, ''));
        const percent = (time / totalTime) * 100;
        ffmpegLogger.info(percent);
        onProgress(percent);
      })
      .run();
  });
}

type VideosFormat = {
  inputPath: string;
  outputPath: string;
};

// 处理视频文件的列表
const processVideos = async (
  videos: VideosFormat[],
  onProgress?: (percent: number, step: VideoStep) => void,
) => {
  let stepNum = 0;
  const outputPaths = []; // 用于存储所有输出路径

  const fps = await videoFpsGet(videos.map((item) => item.inputPath));
  for (const video of videos) {
    stepNum = stepNum + 1;

    const outputPath = await recodeAndResizeVideo({
      inputPath: video.inputPath,
      outputPath: video.outputPath,
      fps,
      onProgress: (percent: number) => {
        onProgress?.(percent, {
          step: stepNum,
          sumStep: videos.length + 1,
        });
      },
    });
    outputPaths.push(outputPath); // 添加到输出路径数组中
  }

  return outputPaths; // 返回所有输出路径
};

// info 视频转换前码率统一
export async function videoUnifyFormat({
  filePath,
  fileOutputPath,
  onOk,
  onError,
  onProgress,
}: VideoMergeFragmentProps) {
  // info 检查静态资源文件夹
  const isHave = await isExistFolder(tempDirPath);

  if (!isHave) {
    // info 创建
    await mkdirFolder(tempDirPath);
  }

  const formatDirPath = `${path.join(MERGE_VIDEO_PATH, `formatDir`)}`;

  // info 检查静态资源文件夹
  const isHaveFormatDirPath = await isExistFolder(formatDirPath);

  if (!isHaveFormatDirPath) {
    // info 创建
    mkdirFolder(formatDirPath);
  }

  const formatVideoPath = filePath.map((item) => {
    const mergeVideoName = `${uuidV4().replaceAll('-', '')}.mp4`;
    return {
      inputPath: item,
      outputPath: `${formatDirPath}/${mergeVideoName}`,
    };
  });

  // 重新编码并缩放视频
  const formatMp4 = await processVideos(formatVideoPath, onProgress);
  const sumStep = formatVideoPath.length + 1;

  await videoMergeFragment({
    filePath: formatMp4 as string[],
    onOk,
    onError,
    onProgress,
    formatDirPath,
    fileOutputPath,
    videoStep: {
      step: sumStep,
      sumStep: sumStep,
    },
  });

  // formatMp4.map((item) => fs.unlinkSync(item as string));
  return;
}
