// info 浏览器 MCP Server - CDP 控制器核心常量与类型
// info 通过 Chrome DevTools Protocol 控制独立的 BrowserWindow,提供页面自动化能力
// info 参考 CDP 协议标准,使用 Electron 的 webContents.debugger 作为 CDP 传输层

// info 会话 partition 常量
// info 普通模式使用持久化 partition(保留 cookie/localStorage),私有模式使用内存 partition
export const SESSION_KEY_DEFAULT = 'browser-mcp-default';
export const SESSION_KEY_PRIVATE = 'browser-mcp-private';

// info 标签栏高度(像素)
export const TAB_BAR_HEIGHT = 40;

// info User-Agent(模拟桌面 Chrome,避免被识别为机器人)
export const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

// info 默认超时(ms)
export const DEFAULT_NAVIGATION_TIMEOUT_MS = 10_000;
export const DEFAULT_EXECUTE_TIMEOUT_MS = 5_000;
export const DEFAULT_SCREENSHOT_TIMEOUT_MS = 5_000;

// info 最大窗口数(LRU 淘汰)
export const DEFAULT_MAX_WINDOWS = 5;

// info 空闲超时(ms,超过未活动则自动关闭,默认 5 分钟)
export const DEFAULT_IDLE_TIMEOUT_MS = 5 * 60 * 1000;

// info 单次读取内容上限(防 token 爆炸)
export const DEFAULT_MAX_CONTENT_CHARS = 100_000;

// info 截图格式
export type ScreenshotFormat = 'png' | 'jpeg';

// info 抓取内容支持的输出格式
export type FetchFormat = 'html' | 'txt' | 'markdown' | 'json';

// info 标签页信息
export interface TabInfo {
  // info 标签 ID
  id: string;
  // info 当前 URL
  url: string;
  // info 页面标题
  title: string;
  // info 最近活跃时间戳(ms)
  lastActive: number;
}

// info 窗口信息
export interface WindowInfo {
  // info 窗口 key(按 privateMode 区分)
  windowKey: string;
  // info 是否私有模式
  privateMode: boolean;
  // info Electron BrowserWindow 句柄(运行时注入,测试时为 null)
  window: import('electron').BrowserWindow | null;
  // info 标签页集合(tabId → TabInfo + view)
  tabs: Map<string, TabInfo & { view: import('electron').BrowserView | null }>;
  // info 当前活跃 tabId
  activeTabId: string | null;
  // info 最近活跃时间戳(ms)
  lastActive: number;
}

// info open 操作返回的结果
export interface OpenResult {
  // info 导航完成后的 URL(可能与请求 URL 不同,如发生重定向)
  currentUrl: string;
  // info 页面标题
  title: string;
  // info 标签 ID(后续操作需引用)
  tabId: string;
}

// info fetch 操作返回的结果
export interface FetchResult {
  // info 标签 ID
  tabId: string;
  // info 抓取的内容(字符串或 JSON 对象)
  content: string | object;
}

// info screenshot 操作返回的结果
export interface ScreenshotResult {
  // info base64 编码的图像数据
  data: string;
  // info MIME 类型
  mimeType: string;
}

// info list_tabs 操作返回的简要标签信息
export interface TabSummary {
  tabId: string;
  url: string;
  title: string;
}
