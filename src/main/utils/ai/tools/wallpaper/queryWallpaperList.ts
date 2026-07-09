import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { DesktopWallpaper } from '../../../nodeServer/store/desktopWallpaper';

/** queryWallpaperList 工具参数类型 */
type QueryWallpaperListParams = {
  /** 页码，默认为 1 */
  page?: number;
  /** 每页数量，默认为 20 */
  pageSize?: number;
  /** 按壁纸名称过滤 */
  name?: string;
  /** 按壁纸类型过滤 */
  type?: string;
};

/** 工具参数定义 */
const parameters = z.object({
  page: z.number().describe('页码，默认为 1').optional(),
  pageSize: z.number().describe('每页数量，默认为 20').optional(),
  name: z.string().describe('按壁纸名称过滤').optional(),
  type: z.string().describe('按壁纸类型过滤').optional(),
});

/**
 * 查询桌面壁纸列表工具
 * 支持分页查询和按名称、类型过滤
 */
export const queryWallpaperList: AnyAgentTool<QueryWallpaperListParams> = {
  name: 'queryWallpaperList',
  description: '查询桌面壁纸列表。',
  parameters,
  execute: async (params) => {
    const { page = 1, pageSize = 20, name, type } = params;

    try {
      const data = await DesktopWallpaper.queryWallpaper({
        page,
        pageSize,
        name,
        type,
      });

      return data;
    } catch (error) {
      if (error instanceof Error) {
        return `Error querying wallpaper list: ${error.message}`;
      }

      return `Error querying wallpaper list: ${String(error)}`;
    }
  },
};
