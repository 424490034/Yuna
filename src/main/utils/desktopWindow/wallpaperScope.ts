import type { DesktopVideoPlayControlType } from '../nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import {
  createLegacyWallpaperDisplayId,
  getWallpaperDisplayIdByIndex,
} from './wallpaperDisplayId';

// info 归一化生效范围参数(undefined 表示不限定窗口)
export const normalizeWallpaperScope = (
  scope?: string | string[],
): string[] | undefined => {
  if (!scope) {
    return undefined;
  }
  return Array.isArray(scope) ? scope : [scope];
};

// info 获取指定序号壁纸窗口的候选通信ID(兼容旧版索引ID)
export const getWallpaperWindowIds = (
  control: DesktopVideoPlayControlType,
  index: number,
): string[] => {
  const ids: string[] = [];

  const currentId = getWallpaperDisplayIdByIndex(control.wallpaperIds, index);
  if (currentId) {
    ids.push(currentId);
  }

  const legacyId = createLegacyWallpaperDisplayId(index);
  if (!ids.includes(legacyId)) {
    ids.push(legacyId);
  }

  return ids;
};

// info 判断壁纸窗口是否命中生效范围
export const isWallpaperScopeMatched = (
  scope: string[] | undefined,
  windowIds: string[],
): boolean => {
  // info 未限定范围时全部生效
  if (!scope) {
    return true;
  }
  return windowIds.some((id) => scope.includes(id));
};
