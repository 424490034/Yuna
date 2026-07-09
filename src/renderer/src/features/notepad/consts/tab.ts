/**
 * 标签页尺寸配置
 */
export const TAB_CONFIG = {
  /** 标签页最小宽度 */
  MIN_WIDTH: 100,

  /** 标签页最大宽度 */
  MAX_WIDTH: 200,

  /** 标签页高度 */
  HEIGHT: 30,

  /** 标签页间距 */
  GAP: 2,

  /** 标签页内边距 */
  PADDING: '0 10px',

  /** 最大标签页数量 */
  MAX_TABS: 20,

  /** 新标签页默认标题 */
  NEW_TAB_TITLE: '无标题',
} as const;

/**
 * 窗口工具栏配置
 */
export const CHROME_CONFIG = {
  /** 工具栏高度 */
  HEIGHT: 38,

  /** 工具栏内边距 */
  PADDING: '0 8px',
} as const;
