/**
 * 标签页配置
 */
export const TAB_CONFIG = {
  /** 标签页最小宽度 */
  MIN_WIDTH: 120,

  /** 标签页最大宽度 */
  MAX_WIDTH: 240,

  /** 标签页默认宽度 */
  DEFAULT_WIDTH: 180,

  /** 标签页高度 */
  HEIGHT: 32,

  /** 标签页间距 */
  GAP: 4,

  /** 标签页内边距 */
  PADDING: '0 12px',

  /** 最大标签页数量 */
  MAX_TABS: 20,

  /** 新标签页标题 */
  NEW_TAB_TITLE: '新标签页',

  /** 新标签页默认 URL */
  NEW_TAB_URL: 'about:blank',
} as const;

/**
 * 地址栏配置
 */
export const ADDRESS_BAR_CONFIG = {
  /** 地址栏高度 */
  HEIGHT: 42,

  /** 地址栏内边距 */
  PADDING: '0 12px',

  /** 导航按钮大小 */
  NAV_BUTTON_SIZE: 30,

  /** 导航按钮间距 */
  NAV_BUTTON_GAP: 6,

  /** 输入框高度 */
  INPUT_HEIGHT: 30,
} as const;

/**
 * 书签栏配置
 */
export const BOOKMARK_BAR_CONFIG = {
  /** 书签栏高度 */
  HEIGHT: 32,

  /** 书签栏内边距 */
  PADDING: '0 16px',

  /** 书签项间距 */
  ITEM_GAP: 8,
} as const;

/**
 * 标签栏配置
 */
export const TAB_BAR_CONFIG = {
  /** 标签栏高度 */
  HEIGHT: 36,

  /** 标签栏内边距 */
  PADDING: '0 8px',
} as const;

/**
 * 窗口融合标题栏配置
 */
export const WINDOW_CHROME_CONFIG = {
  /** 标题栏高度 */
  HEIGHT: 40,

  /** 标题栏内边距 */
  PADDING: '0 8px',

  /** 拖拽区最小宽度 */
  DRAG_AREA_MIN_WIDTH: 80,
} as const;
