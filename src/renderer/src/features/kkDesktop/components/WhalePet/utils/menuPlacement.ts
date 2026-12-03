/**
 * menuPlacement — 右键菜单主面板与子菜单的视口避让计算。
 *
 * 主面板优先落在点击点，超出右/下边界时向内翻转并给出滚动高度；
 * 子菜单优先向右展开，空间不足翻到左侧，纵向夹取到视口内，超高时内部滚动。
 */

/** 视口尺寸 */
export interface MenuViewport {
  /** 视口宽 */
  width: number;
  /** 视口高 */
  height: number;
}

/** 主面板落点 */
export interface RootMenuPosition {
  /** 左边界 */
  left: number;
  /** 上边界 */
  top: number;
  /** 最大高度（超出内部滚动） */
  maxHeight: number;
}

/** 子菜单锚点（触发项实测矩形） */
export interface MenuAnchorRect {
  /** 左边界 */
  left: number;
  /** 右边界 */
  right: number;
  /** 上边界 */
  top: number;
  /** 下边界 */
  bottom: number;
}

/** 子菜单落点 */
export interface SubMenuPosition {
  /** 左边界 */
  left: number;
  /** 上边界 */
  top: number;
  /** 最大高度（超出内部滚动） */
  maxHeight: number;
}

/** 菜单与视口边缘间距 */
const MENU_MARGIN = 8;
/** 子菜单与触发项间距 */
const SUBMENU_GAP = 4;

/** 夹取数值到区间 */
const clampValue = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/** 计算主菜单落点：右/下越界时翻转，底部不足时滚动 */
export const computeRootMenuPosition = (params: {
  /** 点击点 x */
  x: number;
  /** 点击点 y */
  y: number;
  /** 面板实测宽 */
  width: number;
  /** 面板实测高 */
  height: number;
  /** 视口 */
  viewport: MenuViewport;
}): RootMenuPosition => {
  const { x, y, width, height, viewport } = params;
  const left = clampValue(x, MENU_MARGIN, viewport.width - width - MENU_MARGIN);
  const below = viewport.height - y - MENU_MARGIN;
  const above = y - MENU_MARGIN;
  // info 下方放不下且上方更宽裕时翻到点击点上方
  const top =
    height > below && above > below
      ? Math.max(MENU_MARGIN, y - height)
      : clampValue(y, MENU_MARGIN, viewport.height - height - MENU_MARGIN);
  return {
    left,
    top,
    maxHeight: Math.max(0, viewport.height - top - MENU_MARGIN),
  };
};

/** 计算子菜单落点：优先右侧，空间不足翻到左侧，纵向夹取 */
export const computeSubMenuPosition = (params: {
  /** 触发项矩形 */
  anchor: MenuAnchorRect;
  /** 子菜单实测宽 */
  width: number;
  /** 子菜单实测高 */
  height: number;
  /** 视口 */
  viewport: MenuViewport;
}): SubMenuPosition => {
  const { anchor, width, height, viewport } = params;
  const canOpenRight = anchor.right + SUBMENU_GAP + width <= viewport.width - MENU_MARGIN;
  const left = canOpenRight
    ? anchor.right + SUBMENU_GAP
    : clampValue(anchor.left - width - SUBMENU_GAP, MENU_MARGIN, viewport.width - width - MENU_MARGIN);
  const top = clampValue(anchor.top, MENU_MARGIN, viewport.height - height - MENU_MARGIN);
  return {
    left,
    top,
    maxHeight: Math.max(0, viewport.height - top - MENU_MARGIN),
  };
};
