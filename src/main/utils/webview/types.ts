/**
 * WebView 类型枚举
 */
export enum WebViewType {
  /** 通用 WebView 组件 - 单页面，拦截新窗口在当前页面打开 */
  GENERAL = 'general',

  /** Edge 浏览器 - 多标签页，新窗口在新标签页打开 */
  EDGE_BROWSER = 'edge-browser',

  /** 控制台 WebView - 简单展示，不拦截新窗口 */
  CONSOLE = 'console',
}

/**
 * 新窗口打开方式
 */
export type WindowOpenDisposition =
  | 'default'
  | 'foreground'
  | 'background'
  | 'foreground-tab'
  | 'background-tab'
  | 'new-window'
  | 'save-to-disk'
  | 'other'
  | string;

/**
 * 新标签页请求数据
 */
export interface NewTabRequestData {
  /** 要打开的 URL */
  url: string;

  /** 打开方式 */
  disposition: WindowOpenDisposition;

  /** 时间戳 */
  timestamp: number;

  /** 来源 WebContents ID */
  sourceWebContentsId?: number;
}
