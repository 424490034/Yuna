import { IconSize } from '../../consts/dock';

// info Dock图标容器基准宽度映射
export const DOCK_ICON_CONTAINER_WIDTH: Record<IconSize, number> = {
  [IconSize.Small]: 48,
  [IconSize.Medium]: 64,
  [IconSize.Large]: 80,
};

// info Dock图标图片基准宽度映射
export const DOCK_ICON_IMAGE_WIDTH: Record<IconSize, number> = {
  [IconSize.Small]: 36,
  [IconSize.Medium]: 52,
  [IconSize.Large]: 68,
};

// info Dock图标基准间距
export const DOCK_ITEM_GAP = 4;

// info Dock内容基准内边距
export const DOCK_CONTENT_PADDING = 8;

// info Dock主轴两端安全留白
export const DOCK_SAFE_MAIN_INSET = 32;

// info Dock图标最小自适应尺寸
export const DOCK_MIN_TILE_SIZE = 16;

// info Dock图标基准圆角
export const DOCK_ICON_BASE_RADIUS = 16;

// info Dock底板基准圆角
export const DOCK_PLATE_BASE_RADIUS = 19.2;

// info 流体球基准尺寸映射
export const DOCK_ORB_BASE_SIZE: Record<IconSize, number> = {
  [IconSize.Small]: 60,
  [IconSize.Medium]: 80,
  [IconSize.Large]: 100,
};
