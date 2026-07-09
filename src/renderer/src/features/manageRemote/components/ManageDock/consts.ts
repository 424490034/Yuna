import { IconSize } from '../../consts/dock';

// info Dock图标容器类名映射
export const DOCK_ICON_SIZE_CLASSES: Record<IconSize, string> = {
  [IconSize.Small]: 'w-12 h-12',
  [IconSize.Medium]: 'w-16 h-16',
  [IconSize.Large]: 'w-20 h-20',
};

// info Dock图标容器宽度映射
export const DOCK_ICON_CONTAINER_WIDTH: Record<IconSize, number> = {
  [IconSize.Small]: 48,
  [IconSize.Medium]: 64,
  [IconSize.Large]: 80,
};

// info Dock图标图片宽度映射
export const DOCK_ICON_IMAGE_WIDTH: Record<IconSize, number> = {
  [IconSize.Small]: 36,
  [IconSize.Medium]: 52,
  [IconSize.Large]: 68,
};

// info Dock图标间距
export const DOCK_GAP = 8;

// info Dock安全横向边距
export const DOCK_SAFE_HORIZONTAL_PADDING = 32;
