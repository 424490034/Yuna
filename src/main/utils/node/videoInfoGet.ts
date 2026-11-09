import ffmpeg from 'fluent-ffmpeg';
import fs from 'fs';
import { applyFfmpegRuntimePaths } from './ffmpegRuntimeApply';
import { VideoInfoCacheModel } from '../nodeServer/store/video/info/videoInfoCache';
import path from 'path';
import {
  CoverImagesType,
  CoverMusicType,
  CoverVideoType,
} from '../nodeServer/consts/file';
import { VideoTypes } from '../../../renderer/src/consts/video';
import { ImageTypes } from '../../../renderer/src/consts/images';
import { videoGetCover } from './fluentFfmpegFormat';
import { IMAGE_AND_VIDEO_SCREENSHOT_PATH } from '../../config/folderAssets';
import { imageCover } from './musicCover';

/**
 * 将字节大小转换为可读的 MB 格式
 * @param sizeInBytes 文件大小（字节）
 * @returns 转换后的字符串（如 "1.23 MB"）
 */
function formatBytesToMB(sizeInBytes: number): string {
  const sizeInMB = sizeInBytes / (1024 * 1024); // 字节转 MB
  return `${sizeInMB.toFixed(2)} MB`; // 保留两位小数
}

export type VideoFileInfo = {
  path: string;
  info: ffmpeg.FfprobeData & {
    bitrate: string | undefined;
    width: number | undefined;
    height: number | undefined;
    fps: number;
  };
  stat: fs.Stats & {
    ino: number;
  };
  id: string;
  previewCover?: string;
};

async function getPreviewImage(filePath: string): Promise<string | undefined> {
  let previewCover: string | undefined;
  // info 缓存封面获取
  const ext = path.extname(filePath);

  if (CoverMusicType.indexOf(ext as VideoTypes) !== -1) {
    previewCover = await imageCover(filePath, IMAGE_AND_VIDEO_SCREENSHOT_PATH);
  } else if (CoverVideoType.indexOf(ext as VideoTypes) !== -1) {
    const { filePath: previewImage } = await videoGetCover(
      filePath,
      IMAGE_AND_VIDEO_SCREENSHOT_PATH
    );

    previewCover = previewImage;
  } else if (CoverImagesType.indexOf(ext as ImageTypes) !== -1) {
    previewCover = filePath;
  }

  return previewCover;
}

// info 获取视频文件的基本信息
export const getVideoFileInfo = async (
  filePath: string,
  needCover?: boolean
): Promise<VideoFileInfo> => {
  const stats = fs.statSync(filePath);
  const id = stats.ino !== undefined ? `${stats.ino}` : filePath;
  const cacheData = VideoInfoCacheModel.queryCache(id);
  let previewCover: string | undefined;

  if (cacheData) {
    if (needCover && cacheData.previewCover) {
      return cacheData;
    } else if (!needCover && !cacheData.previewCover) {
      return cacheData;
    }
  }
  if (needCover) {
    previewCover = await getPreviewImage(filePath);
  }

  return new Promise((resolve, reject) => {
    // info 调用前刷新全局路径：兼容应用启动后才通过转换内核安装 ffmpeg 的场景
    applyFfmpegRuntimePaths();
    ffmpeg.ffprobe(filePath, (err, metadata) => {
      if (err) return reject(err);
      const stream = metadata.streams[0]; // 通常使用第一个视频流
      const info = {
        ...stream,
        bitrate: stream.bit_rate,
        width: stream.width,
        height: stream.height,
        fps:
          (((stream.r_frame_rate || stream.avg_frame_rate) as string).split(
            '/'
          )[0] as unknown as number) /
            (((stream.r_frame_rate || stream.avg_frame_rate) as string).split(
              '/'
            )[1] as unknown as number) || 0,
      };

      const data = {
        path: filePath,
        info: info,
        stat: {
          ...stats,
          size: formatBytesToMB(stats.size),
        },
        id,
        previewCover,
      } as unknown as VideoFileInfo;

      VideoInfoCacheModel.addVideoCache(data);

      resolve(data);
    });
  });
};
