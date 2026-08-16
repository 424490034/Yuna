// info 浏览器 MCP Server - CDP 控制器抽象接口
// info 定义浏览器控制契约,具体实现由 ElectronCdpBrowserController 提供
// info 测试时可注入 mock 实现避免依赖真实 Electron

import type {
  FetchFormat,
  FetchResult,
  OpenResult,
  ScreenshotFormat,
  ScreenshotResult,
  TabSummary,
} from './constants';

// info 浏览器控制器接口
// info 所有方法均为异步,具体实现负责创建窗口、附加 debugger、执行 CDP 命令
export interface IBrowserController {
  // info 打开 URL(导航完成后返回当前 URL/标题/tabId)
  // info 若指定 format,则同时抓取页面内容
  open(
    url: string,
    options?: {
      timeout?: number;
      privateMode?: boolean;
      newTab?: boolean;
      showWindow?: boolean;
      format?: FetchFormat;
      selector?: string;
      maxChars?: number;
    },
  ): Promise<OpenResult & { content?: string | object }>;

  // info 在页面上下文执行 JavaScript
  execute(
    code: string,
    options?: {
      timeout?: number;
      privateMode?: boolean;
      tabId?: string;
    },
  ): Promise<unknown>;

  // info 截图
  screenshot(
    options?: {
      fullPage?: boolean;
      format?: ScreenshotFormat;
      quality?: number;
      privateMode?: boolean;
      tabId?: string;
    },
  ): Promise<ScreenshotResult>;

  // info 列出所有标签页
  listTabs(privateMode?: boolean): Promise<TabSummary[]>;

  // info 切换活跃标签
  switchTab(privateMode: boolean, tabId: string): Promise<void>;

  // info 关闭指定标签
  closeTab(privateMode: boolean, tabId: string): Promise<void>;

  // info 重置浏览器状态(关闭所有窗口/指定窗口/指定标签)
  reset(privateMode?: boolean, tabId?: string): Promise<void>;

  // info 释放全部资源(关闭所有窗口并移除全局监听,server 关闭时调用)
  dispose(): Promise<void>;

  // info 抓取页面内容(与 open+format 等价的独立方法)
  fetch(
    url: string,
    format: FetchFormat,
    options?: {
      timeout?: number;
      privateMode?: boolean;
      newTab?: boolean;
      showWindow?: boolean;
      selector?: string;
      maxChars?: number;
    },
  ): Promise<FetchResult>;
}
