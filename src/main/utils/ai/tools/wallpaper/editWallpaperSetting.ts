// info editWallpaperSetting — 修改壁纸窗口附加配置指定项工具
// info 接收需修改的字段，写入 store 后可选重建壁纸窗口使修改即时生效

import * as z from 'zod';
import type { AnyAgentTool } from '../_shared/toolTypes';
import { WallpaperAttachConfigStore } from '../../../nodeServer/store/desktopWallpaper/wallpaperAttachConfig';
import { closeWallpaper, openDesktopWindow } from '../../../desktopWindow';
import { ElectronControlModel } from '../../../nodeServer/store/electron/control';
import { ElectronControlKey } from '../../../nodeServer/types/electron/control';
import type { WallpaperAttachConfigType } from '../../../nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

/** 修改壁纸设置工具参数类型 */
type EditWallpaperSettingParams = {
  /** 需修改的字段（WallpaperAttachConfigType 的可写字段子集） */
  changes: Partial<WallpaperAttachConfigType>;
  /** 是否重建壁纸窗口使修改即时生效（默认 false） */
  rebuildWindow?: boolean;
};

/** 工具返回结果 */
type EditWallpaperSettingResult = {
  /** 是否修改成功 */
  success: boolean;
  /** 更新后的完整配置 */
  config: WallpaperAttachConfigType;
  /** 是否触发了窗口重建 */
  windowRebuilt?: boolean;
};

/**
 * 可修改字段（zod schema）
 * 覆盖 WallpaperAttachConfigType 的用户可写字段，均 optional
 */
const writableFieldsSchema = z
  .object({
    aboveIcons: z.boolean().optional(),
    forwardMouseInput: z.boolean().optional(),
    forwardKeyboardInput: z.boolean().optional(),
    mouseFilter: z.boolean().optional(),
    cornerPreference: z.number().optional(),
    windowTransparency: z.number().optional(),
    wallpaperPattern: z.enum(['pure', 'macos']).optional(),
    performanceMode: z.enum(['normal', 'extreme', 'powerSaving']).optional(),
    smartPerformance: z.boolean().optional(),
    smartPerformanceInterval: z.number().optional(),
    smartPerformanceThreshold: z.number().optional(),
    idlePause: z.boolean().optional(),
    idlePauseThreshold: z.number().optional(),
    batterySaverPause: z.boolean().optional(),
    lockScreenPause: z.boolean().optional(),
    wallpaperVolume: z.number().optional(),
    wallpaperMuted: z.boolean().optional(),
    taskbarAccent: z.boolean().optional(),
    taskbarAccentState: z.number().optional(),
    taskbarAccentColor: z.number().optional(),
    taskbarInsetsEnabled: z.boolean().optional(),
  })
  .strict();

/** 工具参数定义 */
const parameters = z.object({
  changes: writableFieldsSchema.describe('需修改的配置字段'),
  rebuildWindow: z
    .boolean()
    .describe('是否重建壁纸窗口使修改即时生效（默认 false）')
    .optional(),
});

/**
 * 触发壁纸窗口重建
 * 与 rebuildWindow 端点逻辑一致：detach → 2s 延迟 → re-attach
 * 仅在壁纸窗口已打开时执行
 */
async function rebuildWallpaperWindow(): Promise<boolean> {
  const isOpenVideoWallPaper = ElectronControlModel.query(
    ElectronControlKey.IsOpenVideoWallPaper,
  );

  if (!isOpenVideoWallPaper) {
    // info 壁纸窗口未打开，无需重建
    return false;
  }

  return new Promise<boolean>((resolve) => {
    closeWallpaper(() => {
      setTimeout(() => {
        openDesktopWindow();
        resolve(true);
      }, 2000);
    });
  });
}

/**
 * 修改壁纸设置工具
 * 修改指定字段后可选重建壁纸窗口使修改即时生效
 */
export const editWallpaperSetting: AnyAgentTool<EditWallpaperSettingParams> = {
  name: 'edit_wallpaper_setting',
  description:
    '修改壁纸窗口附加配置的指定字段（如音量、性能模式、自动暂停、任务栏避让等）。可选择是否重建壁纸窗口使修改即时生效。修改属于可逆操作，但仍建议在执行前与用户确认。',
  parameters,
  execute: async (params) => {
    const { changes, rebuildWindow = false } = params;

    try {
      // info 写入修改并获取更新后的完整配置
      const updatedConfig = WallpaperAttachConfigStore.edit(changes);

      let windowRebuilt = false;

      // info 可选触发窗口重建使修改即时生效
      if (rebuildWindow) {
        windowRebuilt = await rebuildWallpaperWindow();
      }

      const result: EditWallpaperSettingResult = {
        success: true,
        config: updatedConfig,
      };

      if (windowRebuilt) {
        result.windowRebuilt = true;
      }

      return result;
    } catch (error) {
      if (error instanceof Error) {
        return `Error editing wallpaper setting: ${error.message}`;
      }
      return `Error editing wallpaper setting: ${String(error)}`;
    }
  },
};
