// info batchAddWallpapers — 批量添加壁纸工具
// info 接收图片/视频文件或文件夹路径，递归扫描媒体文件，视频自动抽取首帧作封面，逐条写入壁纸库
// info 可选同时创建播放合辑并绑定这些壁纸
// info 辅助函数位于 utils/mediaScanner.ts

import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import {
  collectMediaFromPaths,
  batchWriteAndPlaylist,
} from './utils/mediaScanner';

/** 批量添加壁纸工具参数类型 */
type BatchAddWallpapersParams = {
  /** 文件或文件夹绝对路径列表 */
  paths: string[];
  /** 壁纸标签（逗号分隔），默认空 */
  tags?: string;
  /** 壁纸描述 */
  remark?: string;
  /** 壁纸类型：线上/本地，默认 local */
  type?: string;
  /** 是否同时创建壁纸播放合辑 */
  createWallpaperPlayList?: boolean;
  /** 合辑名称（createWallpaperPlayList=true 时必填） */
  wallpaperPlayListName?: string;
};

/** 工具参数定义 */
const parameters = z.object({
  paths: z
    .array(z.string())
    .min(1)
    .describe('文件或文件夹的绝对路径列表'),
  tags: z.string().describe('壁纸标签（逗号分隔）').optional(),
  remark: z.string().describe('壁纸描述').optional(),
  type: z.string().describe('壁纸类型（线上/本地，默认 local）').optional(),
  createWallpaperPlayList: z
    .boolean()
    .describe('是否同时创建壁纸播放合辑')
    .optional(),
  wallpaperPlayListName: z
    .string()
    .describe('合辑名称（createWallpaperPlayList=true 时必填）')
    .optional(),
});

/** 工具返回结果 */
type BatchAddResult = {
  /** 成功条数 */
  added: number;
  /** 失败明细 */
  failed: Array<{ path: string; reason: string }>;
  /** 是否创建了合辑 */
  playlistCreated?: boolean;
  /** 合辑 ID */
  playlistId?: number;
};

/**
 * 批量添加壁纸工具
 * 支持文件与文件夹混合输入，递归扫描媒体，视频自动抽封面，可选创建合辑
 */
export const batchAddWallpapers: AnyAgentTool<BatchAddWallpapersParams> = {
  name: 'batch_add_wallpapers',
  description:
    '从用户提供的图片/视频文件或文件夹路径批量创建壁纸库条目。自动识别媒体类型，视频会抽取首帧作为预览封面。可选择同时创建壁纸播放合辑。',
  parameters,
  execute: async (params) => {
    const {
      paths,
      tags = '',
      remark = '',
      type = 'local',
      createWallpaperPlayList = false,
      wallpaperPlayListName,
    } = params;

    // info 合辑名称校验
    if (createWallpaperPlayList && !wallpaperPlayListName) {
      return '创建播放合辑时必须提供 wallpaperPlayListName';
    }

    // info 第一阶段：收集所有媒体文件
    const { media, failed: scanFailed } =
      await collectMediaFromPaths(paths);

    // info 第二阶段：逐条写入 + 可选创建合辑
    const { addedIds, failed: addFailed, playlistCreated, playlistId } =
      await batchWriteAndPlaylist(
        media,
        tags,
        remark,
        type,
        createWallpaperPlayList,
        wallpaperPlayListName,
      );

    // info 组装返回结果
    const result: BatchAddResult = {
      added: addedIds.length,
      failed: [...scanFailed, ...addFailed],
    };

    if (playlistCreated) {
      result.playlistCreated = true;
      if (playlistId !== undefined) {
        result.playlistId = playlistId;
      }
    }

    return result;
  },
};
