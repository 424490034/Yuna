// info 壁纸批量添加辅助函数 — 媒体扫描、类型识别、单条写入
// info 从 batchAddWallpapers.ts 提取，保持主文件 ≤250 行

import * as path from 'path';
import { DesktopWallpaper } from '../../../../nodeServer/store/desktopWallpaper';
import { DesktopVideoPlayList } from '../../../../nodeServer/store/desktopWallpaper/desktopVideoPlayList';
import { videoFileVerify } from '../../../../fileType/videoFile';
import { imageFileVerify } from '../../../../fileType/imageFile';
import { videoGetCover } from '../../../../node/fluentFfmpegFormat';
import { readDirectoryRecursivelySync } from '../../../../node/utils';
import { isExistFolder, isStatFolder } from '../../../../node/utils';
import type { DesktopWallpaperModel } from '../../../../nodeServer/types/desktopWallpaper';

/** 单条媒体文件识别结果 */
export type MediaItem = {
  /** 文件绝对路径 */
  filePath: string;
  /** 媒体类型：图片 or 视频 */
  mediaType: 'image' | 'video';
};

/** 失败项记录 */
export type FailedItem = {
  /** 失败文件路径 */
  path: string;
  /** 失败原因 */
  reason: string;
};

/**
 * 识别单个路径的媒体类型
 * 文件夹返回 null（需递归），文件返回对应媒体类型或 null（非媒体）
 */
export async function detectMediaFile(
  filePath: string,
): Promise<MediaItem | null> {
  // info 判定视频（isAudio 不传，默认视频）
  const videoType = await videoFileVerify(filePath);
  if (videoType) {
    return { filePath, mediaType: 'video' };
  }

  // info 判定图片
  const imageType = await imageFileVerify(filePath);
  if (imageType) {
    return { filePath, mediaType: 'image' };
  }

  return null;
}

/** 递归扫描文件夹，收集所有图片/视频文件 */
export async function scanDirectory(
  dirPath: string,
): Promise<MediaItem[]> {
  // info 递归读取（最大 5 层，避免极深目录卡死）
  const allFiles = readDirectoryRecursivelySync(dirPath, 5);
  const mediaItems: MediaItem[] = [];

  for (const filePath of allFiles) {
    const media = await detectMediaFile(filePath);
    if (media) {
      mediaItems.push(media);
    }
  }

  return mediaItems;
}

/**
 * 扫描输入路径列表，收集全部媒体文件与失败记录
 * 自动区分文件与文件夹，文件夹递归扫描
 */
export async function collectMediaFromPaths(
  paths: string[],
): Promise<{ media: MediaItem[]; failed: FailedItem[] }> {
  const allMedia: MediaItem[] = [];
  const failed: FailedItem[] = [];

  for (const inputPath of paths) {
    try {
      // info 校验路径存在
      const isExist = (await isExistFolder(inputPath)) as boolean;
      if (!isExist) {
        failed.push({ path: inputPath, reason: '路径不存在' });
        continue;
      }

      // info 判定是文件夹还是文件
      const isFolder = isStatFolder(inputPath);
      if (isFolder) {
        // info 文件夹递归扫描
        const folderMedia = await scanDirectory(inputPath);
        allMedia.push(...folderMedia);
      } else {
        // info 单文件直接判定
        const media = await detectMediaFile(inputPath);
        if (media) {
          allMedia.push(media);
        } else {
          failed.push({ path: inputPath, reason: '非图片/视频文件' });
        }
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({ path: inputPath, reason });
    }
  }

  return { media: allMedia, failed };
}

/** 将单个媒体文件写入壁纸库，返回新壁纸 ID 或失败信息 */
export async function addOneWallpaper(
  item: MediaItem,
  tags: string,
  remark: string,
  type: string,
): Promise<{ wallpaperId?: number; failed?: FailedItem }> {
  try {
    // info 从文件路径提取名称（不含扩展名）
    const baseName = path.basename(
      item.filePath,
      path.extname(item.filePath),
    );

    // info 构造壁纸模型（去 id）
    const wallpaperData: Omit<DesktopWallpaperModel, 'id'> = {
      name: baseName,
      type,
      remark,
      wallpaperType: item.mediaType,
      tags,
    };

    if (item.mediaType === 'video') {
      // info 视频壁纸：填 videoPath，并抽取首帧作封面
      wallpaperData.videoPath = item.filePath;
      try {
        const cover = await videoGetCover(item.filePath);
        wallpaperData.videoPreviewPath = cover.filePath;
      } catch {
        // info 封面抽取失败不阻断写入，仅缺预览图
      }
    } else {
      // info 图片壁纸：填 imagePath，强制为静态壁纸（其他动效暂不支持）
      wallpaperData.imagePath = item.filePath;
      wallpaperData.animateType = 'static';
      wallpaperData.imageAnimateType = 'static';
    }

    // info 写入数据库，返回新 id
    const insertResult = await DesktopWallpaper.addWallpaper(wallpaperData);
    const wallpaperId = Array.isArray(insertResult)
      ? insertResult[0]
      : (insertResult as number | undefined);

    if (wallpaperId === undefined || wallpaperId === null) {
      return {
        failed: { path: item.filePath, reason: '写入数据库未返回有效 ID' },
      };
    }

    return { wallpaperId };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { failed: { path: item.filePath, reason } };
  }
}

/**
 * 批量写入壁纸并可选创建播放合辑
 * 逐条写入数据库，收集新 ID；可选创建合辑并绑定
 */
export async function batchWriteAndPlaylist(
  mediaItems: MediaItem[],
  tags: string,
  remark: string,
  type: string,
  createPlaylist: boolean,
  playlistName?: string,
): Promise<{
  addedIds: number[];
  failed: FailedItem[];
  playlistCreated: boolean;
  playlistId?: number;
}> {
  // info 第一阶段：逐条写入壁纸库，收集新壁纸 ID
  const addedIds: number[] = [];
  const failed: FailedItem[] = [];

  for (const media of mediaItems) {
    const result = await addOneWallpaper(media, tags, remark, type);
    if (result.wallpaperId !== undefined) {
      addedIds.push(result.wallpaperId);
    } else if (result.failed) {
      failed.push(result.failed);
    }
  }

  // info 第二阶段：可选创建播放合辑并绑定
  let playlistCreated = false;
  let playlistId: number | undefined;

  if (createPlaylist && addedIds.length > 0 && playlistName) {
    try {
      const insertResult = await DesktopVideoPlayList.insertPlayList({
        name: playlistName,
      });
      playlistId = Array.isArray(insertResult)
        ? insertResult[0]
        : (insertResult as number | undefined);

      // info 逐条绑定，单条失败不阻断（已绑定的会跳过）
      for (const wallpaperId of addedIds) {
        try {
          if (playlistId !== undefined) {
            await DesktopVideoPlayList.insertPlayToBindList({
              listId: playlistId,
              wallpaperId,
            });
          }
        } catch {
          // info 绑定失败（如重复绑定）跳过，不影响整体
        }
      }

      playlistCreated = true;
    } catch (error) {
      // info 合辑创建失败不阻断已写入的壁纸，仅记录
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({ path: `合辑创建失败: ${playlistName}`, reason });
    }
  }

  return { addedIds, failed, playlistCreated, playlistId };
}