/**
 * SCM 浮动卡片视口布局：主菜单与二级菜单统一做视口钳制。
 *
 * 关键约束：面板底部不得越过视口底部；内容超高时面板在可用高度内滚动，
 * 而不是继续向下延伸（二级菜单从父项中部展开时最容易触发）。
 */

/** 视口尺寸 */
export interface PopoverViewport {
  /** 视口宽度 */
  width: number;
  /** 视口高度 */
  height: number;
}

/** 定位锚点（视口坐标） */
export interface PopoverAnchor {
  /** 左边界 */
  left: number;
  /** 上边界 */
  top: number;
  /** 右边界 */
  right: number;
  /** 下边界 */
  bottom: number;
}

/** 面板布局结果 */
export interface PopoverLayout {
  /** 左偏移 */
  left: number;
  /** 上偏移 */
  top: number;
  /** 可用最大高度 */
  maxHeight: number;
}

/** 默认视口安全边距 */
export const POPOVER_VIEWPORT_MARGIN = 8;

/** 数值夹取 */
const clamp = (value: number, min: number, max: number): number =>
  Math.max(min, Math.min(value, max));

/**
 * 计算主菜单布局：面板完整落在视口内，超高时在剩余高度内滚动
 * @param input 坐标、面板宽度、内容高度与视口
 * @returns 布局
 */
export const computePopoverLayout = (input: {
  /** 期望左偏移 */
  x: number;
  /** 期望上偏移 */
  y: number;
  /** 面板宽度 */
  width: number;
  /** 面板内容高度（scrollHeight） */
  contentHeight: number;
  /** 视口尺寸 */
  viewport: PopoverViewport;
  /** 安全边距 */
  margin?: number;
}): PopoverLayout => {
  const { x, y, width, contentHeight, viewport } = input;
  const margin = input.margin ?? POPOVER_VIEWPORT_MARGIN;
  const maxPanelHeight = Math.max(0, viewport.height - margin * 2);
  const panelHeight = Math.min(Math.max(contentHeight, 1), maxPanelHeight);
  const left = clamp(x, margin, Math.max(margin, viewport.width - width - margin));
  const top = clamp(
    y,
    margin,
    Math.max(margin, viewport.height - margin - panelHeight),
  );
  return {
    left,
    top,
    maxHeight: Math.max(0, viewport.height - margin - top),
  };
};

/**
 * 计算二级菜单布局：优先贴父项右侧，空间不足翻到左侧；
 * 垂直方向同样保证底部不越过视口，超高时内部滚动
 * @param input 父项矩形、子面板宽度、内容高度与视口
 * @returns 布局
 */
export const computeSubmenuLayout = (input: {
  /** 父项矩形 */
  anchor: PopoverAnchor;
  /** 子面板宽度 */
  width: number;
  /** 子面板内容高度（scrollHeight） */
  contentHeight: number;
  /** 视口尺寸 */
  viewport: PopoverViewport;
  /** 安全边距 */
  margin?: number;
}): PopoverLayout => {
  const { anchor, width, contentHeight, viewport } = input;
  const margin = input.margin ?? POPOVER_VIEWPORT_MARGIN;
  const maxPanelHeight = Math.max(0, viewport.height - margin * 2);
  const panelHeight = Math.min(Math.max(contentHeight, 1), maxPanelHeight);
  let left = anchor.right + 2;
  if (left + width > viewport.width - margin) {
    left = anchor.left - width - 2;
  }
  left = clamp(left, margin, Math.max(margin, viewport.width - width - margin));
  const top = clamp(
    anchor.top - 4,
    margin,
    Math.max(margin, viewport.height - margin - panelHeight),
  );
  return {
    left,
    top,
    maxHeight: Math.max(0, viewport.height - margin - top),
  };
};
