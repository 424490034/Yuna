// info pageOpenTool.test.ts：page_open_page 工具行为单测（同 host 复用检测/forceNew/无 url 分支）
// info 定位：以伪 service + 伪视图清单注入依赖，验证对齐 VS Code open_browser_page 的三个核心分支，
// info 确保模型打开 URL 时智能复用已有共享页面而非盲目新建。

import type { EdgeNetworkFilterLike } from '../types';
import { EdgeBrowserViewLike, EdgePlaywrightServiceLike } from './types';
import { createPageOpenTool } from './pageOpenTool';

// info 伪服务：记录 invokeFunction 调用，getSummary 返回固定概要
function createFakeService(): { service: EdgePlaywrightServiceLike; invokedUrls: string[] } {
  const invokedUrls: string[] = [];
  const service: EdgePlaywrightServiceLike = {
    invokeFunction: async (_conversationId, _viewId, fnDef, args) => {
      invokedUrls.push(String(args?.[0] ?? ''));
      return {
        result: String(args?.[0] ?? ''),
        summary: 'Title: Mock\nURL: mock://x\nConsole errors (0): \nConsole warnings: \nPage errors: \n',
      };
    },
    getSummary: async (_conversationId, _viewId, _full) => ({
      title: 'Mock',
      url: 'mock://x',
      activeDialog: undefined,
      fileChooserActive: false,
      events: { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], downloads: [] },
      ariaSnapshot: undefined,
    }),
    waitForPageAndGetSummary: async (_c, _v, expectedUrl) => ({
      title: 'Mock',
      url: expectedUrl,
      activeDialog: undefined,
      fileChooserActive: false,
      events: { consoleErrors: [], consoleWarnings: [], pageErrors: [], failedRequests: [], downloads: [] },
      ariaSnapshot: undefined,
    }),
    captureScreenshot: async () => ({ mode: 'viewport', base64: '' }),
    getConsoleLogs: async () => [],
    replyToDialog: async () => '',
    replyToFileChooser: async () => '',
    waitForDeferredResult: async () => ({ summary: '' }),
    disposeSession: async () => undefined,
  };
  return { service, invokedUrls };
}

// info 便捷构造视图条目
function view(partial: Partial<EdgeBrowserViewLike> & { tabId: string }): EdgeBrowserViewLike {
  return { url: 'about:blank', title: '', shared: false, ...partial };
}

describe('page_open_page（同 host 复用检测）', () => {
  test('同 host 共享页面存在且未传 forceNew 时返回复用提示，不发起导航', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [
        view({ tabId: 'tab-existing', url: 'https://example.com/foo', title: 'Example', shared: true }),
      ],
    });
    const result = await tool.execute({ url: 'https://example.com/bar' });
    expect(String(result)).toContain('已存在同 host 的共享页面');
    expect(String(result)).toContain('[tab-existing]');
    expect(String(result)).toContain('forceNew');
    expect(invokedUrls).toHaveLength(0);
  });

  test('子域后缀也视为同 host（www.example.com 与 example.com）', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [
        view({ tabId: 'tab-www', url: 'https://www.example.com/', title: 'WWW', shared: true }),
      ],
    });
    await tool.execute({ url: 'https://example.com/path' });
    expect(invokedUrls).toHaveLength(0);
  });

  test('forceNew: true 时跳过复用检测并导航', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [
        view({ tabId: 'tab-existing', url: 'https://example.com/foo', title: 'Example', shared: true }),
      ],
    });
    await tool.execute({ url: 'https://example.com/bar', forceNew: true });
    expect(invokedUrls).toEqual(['https://example.com/bar']);
  });

  test('同 host 但未共享的页面不阻断导航', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [
        view({ tabId: 'tab-unshared', url: 'https://example.com/foo', title: 'Example', shared: false }),
      ],
    });
    await tool.execute({ url: 'https://example.com/bar' });
    expect(invokedUrls).toEqual(['https://example.com/bar']);
  });

  test('无效 URL 直接抛错（对齐 VS Code 完整 URL 校验）', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [],
    });
    await expect(tool.execute({ url: 'not a url' })).rejects.toThrow('You must provide a complete, valid URL.');
    expect(invokedUrls).toHaveLength(0);
  });

  test('URL 规范化为绝对 href 后再导航', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [],
    });
    await tool.execute({ url: 'https://example.com' });
    expect(invokedUrls).toEqual(['https://example.com/']);
  });
});

describe('page_open_page（url 省略分支）', () => {
  test('存在共享页面时返回共享清单', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [
        view({ tabId: 'tab-a', url: 'https://example.com/', title: 'Example', shared: true }),
        view({ tabId: 'tab-b', url: 'https://other.com/', title: 'Other', shared: false }),
      ],
    });
    const result = await tool.execute({});
    expect(String(result)).toContain('当前与你共享');
    expect(String(result)).toContain('[tab-a]');
    expect(String(result)).toContain('另有 1 个页面已打开但未共享');
    expect(invokedUrls).toHaveLength(0);
  });

  test('无任何页面时退化为读取当前页概要', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [],
    });
    const result = await tool.execute({});
    expect(String(result)).toContain('Title: Mock');
    expect(invokedUrls).toHaveLength(0);
  });

  test('共享清单中活动页附加 (active) 提示', async () => {
    const { service, invokedUrls } = createFakeService();
    const tool = createPageOpenTool({
      service,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [
        view({ tabId: 'tab-active', url: 'https://example.com/', title: 'Example', shared: true, active: true }),
        view({ tabId: 'tab-bg', url: 'https://other.com/', title: 'Other', shared: true, active: false }),
      ],
    });
    const result = await tool.execute({});
    expect(String(result)).toContain('[tab-active] Example (https://example.com/) (active)');
    expect(String(result)).not.toContain('[tab-bg] Other (https://other.com/) (active)');
    expect(invokedUrls).toHaveLength(0);
  });

  test('网络策略拒绝的共享页面屏蔽标题与 URL，不向模型泄露', async () => {
    const { service, invokedUrls } = createFakeService();
    const networkFilter: EdgeNetworkFilterLike = {
      checkUrl: (url) =>
        url.hostname === 'blocked.com' ? { allowed: false, reason: 'denied by policy' } : { allowed: true },
    };
    const tool = createPageOpenTool({
      service,
      networkFilter,
      getConversationId: () => 'conv-1',
      getActiveViewId: () => 'tab-1',
      listViews: () => [
        view({ tabId: 'tab-blocked', url: 'https://blocked.com/', title: 'Secret', shared: true }),
        view({ tabId: 'tab-ok', url: 'https://ok.com/', title: 'OK', shared: true }),
      ],
    });
    const result = await tool.execute({});
    const text = String(result);
    expect(text).toContain('Blocked by network domain policy');
    expect(text).not.toContain('Secret');
    expect(text).not.toContain('blocked.com');
    expect(text).toContain('[tab-ok] OK (https://ok.com/)');
    expect(invokedUrls).toHaveLength(0);
  });
});
