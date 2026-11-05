import type { WindowsVersionInfo } from '../../../../../../../main/types/native';
import type { WallpaperAttachConfigType } from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import { computeForcedValues } from './configConstraints';

// info 剔除快捷键生效范围字段，该字段由独立下拉即时保存维护
export const omitShortcutScope = (
  config: WallpaperAttachConfigType,
): Partial<WallpaperAttachConfigType> => {
  const {
    shortcutScopeAll: _shortcutScopeAll,
    shortcutScopeWindows: _shortcutScopeWindows,
    ...rest
  } = config;

  return rest;
};

// info 构建底部保存 payload：剔除生效窗口字段并补齐强制配置值
// info 表单中的旧生效窗口快照混入 payload 会覆盖刚保存的新值
export const buildSavePayload = (
  formConfig: WallpaperAttachConfigType,
  winVersion: WindowsVersionInfo | null,
): Partial<WallpaperAttachConfigType> => {
  const rest = omitShortcutScope(formConfig);
  const forced = computeForcedValues(
    rest as WallpaperAttachConfigType,
    winVersion,
  );

  return { ...rest, ...forced };
};

// info 计算远端配置回灌到表单的 payload：保存动作后的首次回流跳过
export const resolveFormSyncPayload = (
  skip: boolean,
  config: WallpaperAttachConfigType,
): Partial<WallpaperAttachConfigType> | null => {
  if (skip) {
    return null;
  }

  return omitShortcutScope(config);
};
