// info 浏览器 MCP Server - CDP 控制器抽象基类
// info 提供默认实现骨架,具体 Electron 实现继承此类
// info 测试时可注入 mock 实现避免依赖真实 Electron

import type { IBrowserController } from './types';
import type {
  OpenResult,
  ScreenshotResult,
  TabSummary,
  FetchResult,
  FetchFormat,
  ScreenshotFormat,
} from './constants';

// info 控制器基类(所有方法默认抛出"未实现"错误)
// info 具体实现需覆盖对应方法
export class BrowserController implements IBrowserController {
  // info 打开 URL
  async open(
    _url: string,
    _options?: {
      timeout?: number;
      privateMode?: boolean;
      newTab?: boolean;
      showWindow?: boolean;
      format?: FetchFormat;
      selector?: string;
      maxChars?: number;
    },
  ): Promise<OpenResult & { content?: string | object }> {
    throw new Error('BrowserController.open 未实现');
  }

  // info 执行 JavaScript
  async execute(
    _code: string,
    _options?: {
      timeout?: number;
      privateMode?: boolean;
      tabId?: string;
    },
  ): Promise<unknown> {
    throw new Error('BrowserController.execute 未实现');
  }

  // info 截图
  async screenshot(
    _options?: {
      fullPage?: boolean;
      format?: ScreenshotFormat;
      quality?: number;
      privateMode?: boolean;
      tabId?: string;
    },
  ): Promise<ScreenshotResult> {
    throw new Error('BrowserController.screenshot 未实现');
  }

  // info 列出标签页
  async listTabs(_privateMode?: boolean): Promise<TabSummary[]> {
    throw new Error('BrowserController.listTabs 未实现');
  }

  // info 切换标签
  async switchTab(_privateMode: boolean, _tabId: string): Promise<void> {
    throw new Error('BrowserController.switchTab 未实现');
  }

  // info 关闭标签
  async closeTab(_privateMode: boolean, _tabId: string): Promise<void> {
    throw new Error('BrowserController.closeTab 未实现');
  }

  // info 重置浏览器状态
  async reset(_privateMode?: boolean, _tabId?: string): Promise<void> {
    throw new Error('BrowserController.reset 未实现');
  }

  // info 抓取页面内容
  async fetch(
    _url: string,
    _format: FetchFormat,
    _options?: {
      timeout?: number;
      privateMode?: boolean;
      newTab?: boolean;
      showWindow?: boolean;
      selector?: string;
      maxChars?: number;
    },
  ): Promise<FetchResult> {
    throw new Error('BrowserController.fetch 未实现');
  }
}