import type { AnyAgentTool } from '../../../ai/tools/_shared/toolTypes';
import { getBaseTools } from '../shared/baseTools';
import { queryWallpaperList } from '../../../ai/tools/wallpaper/queryWallpaperList';
import { switchWallpaper } from '../../../ai/tools/wallpaper/switchWallpaper';
import { batchAddWallpapers } from '../../../ai/tools/wallpaper/batchAddWallpapers';
import { getWallpaperSettings } from '../../../ai/tools/wallpaper/getWallpaperSettings';
import { editWallpaperSetting } from '../../../ai/tools/wallpaper/editWallpaperSetting';

// info 壁纸场景专有工具：查询壁纸、切换壁纸、批量添加壁纸、读取/修改壁纸设置
const wallpaperSpecificTools: AnyAgentTool[] = [
  queryWallpaperList as AnyAgentTool,
  switchWallpaper as AnyAgentTool,
  batchAddWallpapers as AnyAgentTool,
  getWallpaperSettings as AnyAgentTool,
  editWallpaperSetting as AnyAgentTool,
];

// info 获取壁纸场景工具集（基础工具 + 专有工具）
export function getWallpaperAiTools(): AnyAgentTool[] {
  return [...getBaseTools(), ...wallpaperSpecificTools];
}
