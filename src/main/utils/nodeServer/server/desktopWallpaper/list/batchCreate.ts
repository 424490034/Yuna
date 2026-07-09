// info 批量创建壁纸端点 — 接收已组织好的 wallpaperData 数组，逐条写入数据库
// info 可选同时创建播放合辑并绑定这些壁纸
// info 与 batchAddWallpapers 工具的差异：工具接收路径列表需扫描，端点接收已组织好的数据

import { LogicFuncProps } from '../../../router';
import { BatchCreateDesktopWallpaper } from '../../../types/desktopWallpaper';
import type { DesktopWallpaperModel } from '../../../types/desktopWallpaper';
import { DesktopWallpaper } from '../../../store/desktopWallpaper';
import { DesktopVideoPlayList } from '../../../store/desktopWallpaper/desktopVideoPlayList';
import { WallpaperTypeKeys } from '../../../../../../renderer/src/features/videoDesktop/consts/wallpaperType';

export type VideoDesktopBatchCreateRequest = BatchCreateDesktopWallpaper;

/** 批量创建壁纸结果 */
export type BatchCreateResult = {
  // info 成功条数
  added: number;
  // info 失败明细
  failed: Array<{ path: string; reason: string }>;
  // info 是否创建了合辑
  playlistCreated: boolean;
  // info 合辑 ID
  playlistId?: number;
};

type VideoDesktopBatchCreateProps = LogicFuncProps<
  void,
  VideoDesktopBatchCreateRequest
>;

/** 单条 wallpaperData -> DesktopWallpaper 写入数据 */
function buildWallpaperInsertData(
  item: BatchCreateDesktopWallpaper['wallpaperData'][number],
  base: Pick<
    BatchCreateDesktopWallpaper,
    'name' | 'type' | 'remark' | 'tags'
  >,
): Omit<DesktopWallpaperModel, 'id'> {
  // info 壁纸类型：优先用入参，缺省按 image 处理
  const wallpaperType = item.wallpaperType ?? WallpaperTypeKeys.Image;
  const isVideo = wallpaperType === WallpaperTypeKeys.Video;

  // info 构造壁纸模型（共享顶层 name/type/remark/tags）
  const data: Omit<DesktopWallpaperModel, 'id'> = {
    name: base.name,
    type: base.type,
    remark: base.remark,
    tags: base.tags,
    wallpaperType,
    imageAnimateType: item.imageAnimateType,
    imageAudioType: item.imageAudioType,
    imageAudioPath: item.imageAudioPath,
    animateType: item.animateType,
  };

  // info 视频壁纸填 videoPath/videoPreviewPath；图片壁纸填 imagePath
  if (isVideo) {
    data.videoPath = item.wallpaperPath;
    data.videoPreviewPath = item.wallpaperPreviewPath;
  } else {
    data.imagePath = item.wallpaperPath;
  }

  return data;
}

/** 从插入结果提取新壁纸 ID（兼容数组/单值两种返回） */
function pickInsertId(
  result: unknown,
): number | undefined {
  if (Array.isArray(result)) {
    const first = result[0];
    return typeof first === 'number' ? first : undefined;
  }
  return typeof result === 'number' ? result : undefined;
}

/**
 * 批量创建壁纸端点
 * 逐条写入数据库，可选创建播放合辑并绑定
 */
export default async function (
  requestData: VideoDesktopBatchCreateProps,
): Promise<BatchCreateResult> {
  const {
    requestBody: { body },
  } = requestData;

  const {
    name,
    type,
    remark,
    tags,
    createWallpaperPlayList,
    wallpaperPlayListName,
    wallpaperData,
  } = body;

  // info 合辑名称校验：开启但未提供名称 → 直接返回未创建
  if (createWallpaperPlayList && !wallpaperPlayListName) {
    return {
      added: 0,
      failed: [
        {
          path: '__playlist__',
          reason: 'createWallpaperPlayList=true 时需提供 wallpaperPlayListName',
        },
      ],
      playlistCreated: false,
    };
  }

  // info 第一阶段：逐条写入壁纸库，收集新壁纸 ID
  const addedIds: number[] = [];
  const failed: Array<{ path: string; reason: string }> = [];

  for (const item of wallpaperData) {
    try {
      const wallpaperInsertData = buildWallpaperInsertData(item, {
        name,
        type,
        remark,
        tags,
      });
      const insertResult = await DesktopWallpaper.addWallpaper(
        wallpaperInsertData,
      );
      const wallpaperId = pickInsertId(insertResult);

      if (wallpaperId === undefined) {
        failed.push({
          path: item.wallpaperPath,
          reason: '写入数据库未返回有效 ID',
        });
        continue;
      }
      addedIds.push(wallpaperId);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({ path: item.wallpaperPath, reason });
    }
  }

  // info 第二阶段：可选创建播放合辑并绑定
  let playlistCreated = false;
  let playlistId: number | undefined;

  if (createWallpaperPlayList && addedIds.length > 0 && wallpaperPlayListName) {
    try {
      const insertResult = await DesktopVideoPlayList.insertPlayList({
        name: wallpaperPlayListName,
      });
      playlistId = pickInsertId(insertResult);

      // info 逐条绑定，单条失败不阻断（如重复绑定）
      for (const wallpaperId of addedIds) {
        try {
          if (playlistId !== undefined) {
            await DesktopVideoPlayList.insertPlayToBindList({
              listId: playlistId,
              wallpaperId,
            });
          }
        } catch {
          // info 绑定失败跳过，不影响整体
        }
      }
      playlistCreated = true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      failed.push({
        path: `__playlist__:${wallpaperPlayListName}`,
        reason,
      });
    }
  }

  return {
    added: addedIds.length,
    failed,
    playlistCreated,
    playlistId,
  };
}
