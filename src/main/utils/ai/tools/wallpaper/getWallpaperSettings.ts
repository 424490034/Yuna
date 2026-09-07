// info getWallpaperSettings — 读取壁纸窗口附加配置工具
// info 返回 WallpaperSettings 全量配置 + Windows 版本上下文 + 当前系统不可见字段

import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { WallpaperAttachConfigStore } from '../../../nodeServer/store/desktopWallpaper/wallpaperAttachConfig';
import { getNative } from '../../../desktopWindow';
import type { WindowsVersionInfo } from '../../../../types/native';
import type { WallpaperAttachConfigType } from '../../../nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

/** 读取壁纸设置工具参数类型（无参数） */
type GetWallpaperSettingsParams = Record<string, never>;

/** 工具返回结果 */
type GetWallpaperSettingsResult = {
  /** 完整壁纸窗口附加配置 */
  config: WallpaperAttachConfigType;
  /** Windows 版本信息 */
  windowsVersion: WindowsVersionInfo;
  /** 当前系统不可见的字段列表（Win10 隐藏 Win11 专属字段） */
  hiddenFields: string[];
};

/** 工具参数定义（空对象） */
const parameters = z.object({}).describe('无参数');

/**
 * 查询 Windows 版本信息
 * 优先调用原生模块，失败时降级为 Win10 默认值
 */
function queryWindowsVersion(): WindowsVersionInfo {
  const web = getNative();
  if (typeof web.getWindowsVersion === 'function') {
    return web.getWindowsVersion();
  }
  // info 降级：无法获取版本信息时默认为 Win10
  return {
    major: 10,
    minor: 0,
    build: 19045,
    isWindows10OrLower: true,
    isRaisedDesktop: false,
  };
}

/**
 * 基于 Windows 版本计算不可见字段
 * Win10（isWindows10OrLower=true）下隐藏 cornerPreference、windowTransparency
 * （因 Win10 上 setCornerPreference / setWindowLayered 有 bug，与前端 computeVisibility 规则一致）
 */
function computeHiddenFields(windowsVersion: WindowsVersionInfo): string[] {
  if (windowsVersion.isWindows10OrLower) {
    return ['cornerPreference', 'windowTransparency'];
  }
  return [];
}

/**
 * 读取壁纸设置工具
 * 返回当前壁纸窗口附加配置全量字段，附带 Windows 版本上下文与不可见字段
 */
export const getWallpaperSettings: AnyAgentTool<GetWallpaperSettingsParams> = {
  name: 'get_wallpaper_settings',
  description:
    '读取当前壁纸窗口附加配置（WallpaperSettings 全量字段），返回配置对象及当前 Windows 版本上下文，用于理解字段可见性。',
  parameters,
  execute: async () => {
    try {
      const config = WallpaperAttachConfigStore.query();
      const windowsVersion = queryWindowsVersion();
      const hiddenFields = computeHiddenFields(windowsVersion);

      const result: GetWallpaperSettingsResult = {
        config,
        windowsVersion,
        hiddenFields,
      };

      return result;
    } catch (error) {
      if (error instanceof Error) {
        return `Error reading wallpaper settings: ${error.message}`;
      }
      return `Error reading wallpaper settings: ${String(error)}`;
    }
  },
};
