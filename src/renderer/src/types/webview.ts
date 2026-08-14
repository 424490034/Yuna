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
 * WebView 配置接口
 */
export interface WebViewConfig {
  /** WebView 类型 */
  type: WebViewType;

  /** UserAgent 标识（用于主进程识别） */
  userAgentSuffix: string;

  /** WebView ID 前缀 */
  idPrefix: string;

  /** 是否拦截新窗口 */
  interceptNewWindow: boolean;

  /** 新窗口处理方式 */
  newWindowAction: 'current' | 'new-tab' | 'external';

  /** 是否禁用 webSecurity */
  disableWebSecurity: boolean;

  /** 是否允许弹窗 */
  allowPopups: boolean;
}

/**
 * WebView 配置映射
 */
export const WEBVIEW_CONFIGS: Record<WebViewType, WebViewConfig> = {
  [WebViewType.GENERAL]: {
    type: WebViewType.GENERAL,
    userAgentSuffix: 'YunaPlatform/General',
    idPrefix: 'general-webview',
    interceptNewWindow: true,
    newWindowAction: 'current',
    disableWebSecurity: true,
    allowPopups: false,
  },

  [WebViewType.EDGE_BROWSER]: {
    type: WebViewType.EDGE_BROWSER,
    userAgentSuffix: 'YunaPlatform/Edge',
    idPrefix: 'edge-webview',
    interceptNewWindow: true,
    newWindowAction: 'new-tab',
    disableWebSecurity: true,
    allowPopups: true,
  },

  [WebViewType.CONSOLE]: {
    type: WebViewType.CONSOLE,
    userAgentSuffix: 'YunaPlatform/Console',
    idPrefix: 'console-webview',
    interceptNewWindow: false,
    newWindowAction: 'external',
    disableWebSecurity: false,
    allowPopups: false,
  },
};

/**
 * 新标签页请求数据
 */
export interface NewTabRequestData {
  /** 要打开的 URL */
  url: string;

  /** 打开方式 */
  disposition: 'foreground' | 'background' | 'new-window';

  /** 时间戳 */
  timestamp: number;
}
