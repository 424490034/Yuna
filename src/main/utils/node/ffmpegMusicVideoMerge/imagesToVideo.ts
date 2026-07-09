/* eslint-disable no-console */
// info 文件夹下所有图片或者指定数量图片转为视频
import ffmpeg from 'fluent-ffmpeg';
import path from 'path';
import {
  getFileName,
  isExistFolder,
  readDirectoryRecursivelySync,
  unlinkFile,
} from '../utils';
import { winNotification } from '../../ElectronNotification';
import { FFmpegVideoChangeAudio } from './videoChangeAudio';
import { v4 as uuidV4 } from 'uuid';
import { dynamicLogCreate } from '../../logger';

const types = ['.png', '.jpg', '.jpeg'];

export type FFmpegImagesToVideosProps = {
  folderSrc?: string;
  imagesPath?: string[];
  audioSrc?: string;
  outputSrc: string;
  width?: number;
  height?: number;
  duration?: number;
  fadeDuration?: number;
  fps?: number;
  useOverlay?: boolean; // 新增参数：启用overlay过渡
  onProgress?: (percent: string, step: number) => void;
  onOk?: (outputSrc: string) => void;
  onError?: () => void;
};

function assignImagesToVideo(props: FFmpegImagesToVideosProps) {
  const {
    imagesPath,
    outputSrc,
    onProgress,
    onOk,
    audioSrc,
    onError,
    width = 1920,
    height = 1080,
    duration = 5,
    fadeDuration = 1,
    fps = 30,
    useOverlay = true, // 默认不启用overlay
  } = props;

  if (!Array.isArray(imagesPath) || imagesPath.length === 0) {
    winNotification({ title: '未查询到图片', body: '文件路径不存在图片' });
    return;
  }

  const totalDuration = imagesPath.length * duration;
  const fileDir = path.dirname(outputSrc);
  const temporaryVideo = path.join(
    fileDir,
    `${uuidV4()}${path.extname(outputSrc)}`,
  );
  const resolution = `${width}x${height}`;

  const command = ffmpeg();

  // 关键修改：强制每张图片循环生成持续流
  imagesPath.forEach((img) => {
    command.input(img).inputOptions(['-loop 1', `-t ${totalDuration}`]);
  });

  let filterComplex = '';
  if (useOverlay) {
    filterComplex = `color=c=black:s=${width}x${height}:d=${totalDuration}:r=${fps}[base];`;

    imagesPath.forEach((_, index) => {
      const startTime = index * duration;
      const endTime = startTime + duration;

      filterComplex +=
        `[${index}:v]scale=${width}:${height},` +
        `fade=in:st=${startTime}:d=${fadeDuration},` +
        `fade=out:st=${endTime - fadeDuration}:d=${fadeDuration}[img${index}];`;

      if (index === 0) {
        filterComplex += `[base][img${index}]overlay=enable='between(t,${startTime},${endTime})'[tmp${index}];`;
      } else {
        filterComplex += `[tmp${index - 1}][img${index}]overlay=enable='between(t,${startTime},${endTime})'[tmp${index}];`;
      }
    });

    filterComplex += `[tmp${imagesPath.length - 1}]format=yuv420p[v];`;
  } else {
    // 原有zoompan+concat方案
    const filterComplexParts = imagesPath.map((_, index) => {
      const zoompan = `zoompan=z='if(lte(zoom,1.0),1.0,max(0.999,zoom-0.0015))':d=${duration * fps}`;
      const fadeIn = index === 0 ? '' : `,fade=t=in:st=0:d=${fadeDuration}`;
      const fadeOut = `,fade=t=out:st=${duration - fadeDuration}:d=${fadeDuration}`;
      return `[${index}:v]${zoompan}${fadeIn}${fadeOut}[v${index}];`;
    });

    filterComplex =
      filterComplexParts.join(' ') +
      `[${Array.from({ length: imagesPath.length }, (_, i) => `v${i}`).join(
        '][',
      )}]concat=n=${imagesPath.length}:v=1:a=0,format=yuv420p[v];`;
  }
  const fileName = getFileName(outputSrc);

  const logger = dynamicLogCreate(`${fileName}_AssignImages`);

  command
    .complexFilter(filterComplex)
    .outputOptions([
      '-map [v]',
      `-s ${resolution}`,
      `-t ${totalDuration}`,
      '-crf 18',
      '-preset superfast',
      '-tune fastdecode', // 优化解码速度
      // '-x264-params keyint=60:min-keyint=60:no-scenecut', // 减少分析
      '-movflags +faststart',
      '-b:v 5M',
      '-threads 8', // 根据CPU核心数调整（如8线程）
      '-row-mt 1', // 启用行级多线程（针对libx264）
      '-filter_threads 8', // 明确滤镜线程
    ])
    .output(audioSrc ? temporaryVideo : outputSrc)
    .on('progress', (progress) => {
      const percent = calculateProgress(progress.timemark, totalDuration);
      logger.info<string | number>(
        progress.timemark,
        0,
        percent.toFixed(1) + '%',
      );
      onProgress?.(percent.toFixed(1) + '%', 0);
    })
    .on('end', () => {
      winNotification({ title: '视频生成完成', body: '开始处理音频...' });
      if (audioSrc) {
        FFmpegVideoChangeAudio({
          ...props,
          audioSrc,
          videoSrc: temporaryVideo,
          onOk: (output) => {
            unlinkFile(temporaryVideo);
            onOk?.(output);
          },
        });
      } else {
        onOk?.(outputSrc);
      }
    })
    .on('error', async (err) => {
      logger.error<string | Error>('Error:', err);
      if (await isExistFolder(temporaryVideo)) unlinkFile(temporaryVideo);
      onError?.();
    })
    .run();
}

// 辅助函数：计算时间戳进度
function calculateProgress(timeMark: string, total: number): number {
  if (timeMark.indexOf(':') === -1) return 0;
  const parts = timeMark.split(':').map(parseFloat);
  const seconds = parts[0] * 3600 + parts[1] * 60 + parts[2];
  return Math.min((seconds / total) * 100, 99.9);
}

function folderToVideo(props: FFmpegImagesToVideosProps) {
  const { folderSrc, ...rest } = props;

  if (!folderSrc) {
    return;
  }

  const files = readDirectoryRecursivelySync(folderSrc, 1);

  // info 过滤出所有 符合规范 文件
  const imagesFiles: string[] = files.filter(
    (file) => types.indexOf(path.extname(file)) !== -1,
  );

  assignImagesToVideo({ ...rest, imagesPath: imagesFiles });
}

export const FFmpegImagesToVideos = async function (
  props: FFmpegImagesToVideosProps,
) {
  const { folderSrc, imagesPath } = props;
  // info 检查文件是否存在
  const isHaveFolder = folderSrc ? await isExistFolder(folderSrc) : false;

  const isHaveImages = Array.isArray(imagesPath) && imagesPath.length > 0;

  if (!isHaveFolder && !isHaveImages) {
    winNotification({
      title: '文件检查失败',
      body: '传入文件路径无效',
    });
    return;
  }

  // info 文件夹模式
  if (folderSrc) {
    folderToVideo(props);
  }

  // info 图片夹模式
  if (imagesPath) {
    assignImagesToVideo(props);
  }
};
