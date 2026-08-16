/**
 * @jest-environment node
 */
// info 浏览器 MCP Server - CDP 控制器测试(TDD)
// info 通过 mock Electron BrowserWindow/BrowserView/webContents.debugger 验证控制器逻辑
// info 覆盖:协议白名单、导航、JS 执行、内容抓取、截图、标签管理、重置、dispose

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info ---- Electron mock ----
// info 每个 BrowserView 实例附带独立 webContents mock

interface MockWebContents {
  debugger: {
    attach: jest.Mock;
    isAttached: jest.Mock;
    detach: jest.Mock;
    sendCommand: jest.Mock;
  };
  loadURL: jest.Mock;
  getURL: jest.Mock;
  getTitle: jest.Mock;
  setUserAgent: jest.Mock;
  executeJavaScript: jest.Mock;
  on: jest.Mock;
  once: jest.Mock;
  removeListener: jest.Mock;
  isDestroyed: jest.Mock;
  canGoBack: jest.Mock;
  goBack: jest.Mock;
  canGoForward: jest.Mock;
  goForward: jest.Mock;
  reload: jest.Mock;
  setWindowOpenHandler: jest.Mock;
  destroy: jest.Mock;
  emit: (event: string, ...args: unknown[]) => void;
}

// info 构造 webContents mock(支持事件注册与触发)
function createWebContentsMock(): MockWebContents {
  const listeners: Record<string, Array<(...args: unknown[]) => void>> = {};
  const webContents = {
    debugger: {
      attach: jest.fn(() => {
        (webContents as unknown as MockWebContents).debugger.isAttached.mockReturnValue(true);
      }),
      isAttached: jest.fn(() => false),
      detach: jest.fn(),
      sendCommand: jest.fn(),
    },
    loadURL: jest.fn(() => {
      webContents.emit('did-finish-load');
      return Promise.resolve();
    }),
    getURL: jest.fn(() => 'https://example.com/'),
    getTitle: jest.fn(() => 'Example'),
    setUserAgent: jest.fn(),
    executeJavaScript: jest.fn(() => Promise.resolve(undefined)),
    on: jest.fn((event: string, cb: (...args: unknown[]) => void) => {
      listeners[event] = listeners[event] ?? [];
      listeners[event].push(cb);
    }),
    once: jest.fn((event: string, cb: (...args: unknown[]) => void) => {
      listeners[event] = listeners[event] ?? [];
      listeners[event].push(cb);
    }),
    removeListener: jest.fn((event: string) => {
      listeners[event] = [];
    }),
    isDestroyed: jest.fn(() => false),
    canGoBack: jest.fn(() => false),
    goBack: jest.fn(),
    canGoForward: jest.fn(() => false),
    goForward: jest.fn(),
    reload: jest.fn(),
    setWindowOpenHandler: jest.fn(() => ({ action: 'deny' })),
    destroy: jest.fn(),
    emit: (event: string, ...args: unknown[]) => {
      for (const cb of listeners[event] ?? []) {
        cb(...args);
      }
    },
  };
  return webContents as unknown as MockWebContents;
}

// info BrowserView mock 类
class MockBrowserView {
  public webContents: MockWebContents;
  public setBounds: jest.Mock;
  public setAutoResize: jest.Mock;
  public destroy: jest.Mock;

  constructor() {
    this.webContents = createWebContentsMock();
    this.setBounds = jest.fn();
    this.setAutoResize = jest.fn();
    this.destroy = jest.fn();
    createdViews.push(this);
  }
}

// info BrowserWindow mock 类
class MockBrowserWindow {
  public webContents: MockWebContents;
  public setMenuBarVisibility: jest.Mock;
  public show: jest.Mock;
  public close: jest.Mock;
  public minimize: jest.Mock;
  public maximize: jest.Mock;
  public unmaximize: jest.Mock;
  public isMaximized: jest.Mock;
  public isDestroyed: jest.Mock;
  public getContentSize: jest.Mock;
  public addBrowserView: jest.Mock;
  public removeBrowserView: jest.Mock;
  public on: jest.Mock;
  public setBounds: jest.Mock;
  private listeners: Record<string, Array<(...args: unknown[]) => void>>;

  constructor() {
    this.webContents = createWebContentsMock();
    this.setMenuBarVisibility = jest.fn();
    this.show = jest.fn();
    this.close = jest.fn(() => {
      this.emit('closed');
    });
    this.minimize = jest.fn();
    this.maximize = jest.fn();
    this.unmaximize = jest.fn();
    this.isMaximized = jest.fn(() => false);
    this.isDestroyed = jest.fn(() => false);
    this.getContentSize = jest.fn(() => [1200, 800]);
    this.addBrowserView = jest.fn();
    this.removeBrowserView = jest.fn();
    this.on = jest.fn((event: string, cb: (...args: unknown[]) => void) => {
      this.listeners[event] = this.listeners[event] ?? [];
      this.listeners[event].push(cb);
    });
    this.setBounds = jest.fn();
    this.listeners = {};
    createdWindows.push(this);
  }

  public emit(event: string, ...args: unknown[]): void {
    for (const cb of this.listeners[event] ?? []) {
      cb(...args);
    }
  }
}

// info 记录创建的窗口/视图实例,供测试断言
const createdWindows: MockBrowserWindow[] = [];
const createdViews: MockBrowserView[] = [];

jest.mock('electron', () => {
  const electron = jest.requireActual('electron');
  return {
    ...electron,
    app: {
      isReady: jest.fn(() => true),
      whenReady: jest.fn(() => Promise.resolve()),
    },
    BrowserWindow: jest.fn().mockImplementation(() => new MockBrowserWindow()),
    BrowserView: jest.fn().mockImplementation(() => new MockBrowserView()),
    nativeTheme: {
      shouldUseDarkColors: false,
      on: jest.fn(),
      removeListener: jest.fn(),
    },
  };
});

import { BrowserController } from '../controller';

// info 测试辅助:取最近创建窗口/视图的 webContents
function latestWebContents(): MockWebContents {
  const last = createdViews[createdViews.length - 1];
  if (!last) {
    throw new Error('未创建任何 BrowserView');
  }
  return last.webContents;
}

describe('browser MCP: CDP 控制器', () => {
  let controller: BrowserController;

  beforeEach(() => {
    createdWindows.length = 0;
    createdViews.length = 0;
    controller = new BrowserController();
  });

  afterEach(async () => {
    await controller.dispose();
  });

  // info 测试组:协议白名单
  describe('协议白名单', () => {
    // info 测试用例:拒绝 file:// 协议
    it('拒绝 file:// 协议', async () => {
      await expect(controller.open('file:///etc/passwd')).rejects.toThrow('仅支持 http/https');
    });

    // info 测试用例:拒绝 javascript: 协议
    it('拒绝 javascript: 协议', async () => {
      await expect(controller.open('javascript:alert(1)')).rejects.toThrow('仅支持 http/https');
    });

    // info 测试用例:允许 https:// 协议
    it('允许 https:// 协议', async () => {
      const result = await controller.open('https://example.com');
      expect(result.currentUrl).toBe('https://example.com/');
      expect(result.tabId).toBeDefined();
    });
  });

  // info 测试组:open
  describe('open', () => {
    // info 测试用例:导航成功后返回 currentUrl/title/tabId
    it('导航成功返回 currentUrl/title/tabId', async () => {
      const result = await controller.open('https://example.com');
      expect(result.tabId).toBeTruthy();
      expect(result.currentUrl).toBe('https://example.com/');
      expect(result.title).toBe('Example');
    });

    // info 测试用例:open 带 format 时抓取页面内容
    it('open 带 format 时抓取页面内容', async () => {
      // info 先无 format 打开建视图,再 mock sendCommand 供第二次 open 抓取
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({
        result: { value: '<html><body><h1>Hello</h1></body></html>' },
      });
      wc.debugger.isAttached.mockReturnValue(false);

      const result = await controller.open('https://example.com', {
        format: 'markdown',
      });
      expect(result.content).toContain('Hello');
    });
  });

  // info 测试组:execute
  describe('execute', () => {
    // info 测试用例:返回求值结果
    it('返回 Runtime.evaluate 求值结果', async () => {
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({
        result: { value: 'page-title' },
      });
      wc.debugger.isAttached.mockReturnValue(false);

      const value = await controller.execute('document.title');
      expect(value).toBe('page-title');
      expect(wc.debugger.attach).toHaveBeenCalledWith('1.3');
      expect(wc.debugger.sendCommand).toHaveBeenCalledWith('Runtime.evaluate', expect.objectContaining({
        expression: 'document.title',
        returnByValue: true,
      }));
    });

    // info 测试用例:脚本异常时抛错
    it('脚本异常时抛出错误信息', async () => {
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({
        exceptionDetails: {
          exception: { description: 'ReferenceError: a is not defined' },
        },
      });
      wc.debugger.isAttached.mockReturnValue(false);

      await expect(controller.execute('a')).rejects.toThrow('ReferenceError');
    });

    // info 测试用例:返回 null 结果
    it('无返回值时返回 null', async () => {
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({ result: {} });
      wc.debugger.isAttached.mockReturnValue(false);

      const value = await controller.execute('void 0');
      expect(value).toBeNull();
    });
  });

  // info 测试组:fetch
  describe('fetch', () => {
    // info 测试用例:markdown 格式抓取并转换
    it('markdown 格式抓取内容', async () => {
      // info 先 open 建视图,再 mock sendCommand 供 fetch 内部抓取
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({
        result: { value: '<html><body><h1>标题</h1></body></html>' },
      });
      wc.debugger.isAttached.mockReturnValue(false);

      const result = await controller.fetch('https://example.com', 'markdown');
      expect(result.tabId).toBeTruthy();
      expect(typeof result.content).toBe('string');
      expect(result.content).toContain('标题');
    });

    // info 测试用例:json 格式解析
    it('json 格式尝试解析内容', async () => {
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({
        result: { value: '{"ok":true}' },
      });
      wc.debugger.isAttached.mockReturnValue(false);

      const result = await controller.fetch('https://example.com', 'json');
      expect(result.content).toEqual({ ok: true });
    });
  });

  // info 测试组:screenshot
  describe('screenshot', () => {
    // info 测试用例:返回 base64 图片数据
    it('返回 Page.captureScreenshot 结果', async () => {
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({ data: 'base64data' });
      wc.debugger.isAttached.mockReturnValue(false);

      const result = await controller.screenshot({ format: 'png' });
      expect(result.data).toBe('base64data');
      expect(result.mimeType).toBe('image/png');
    });

    // info 测试用例:jpeg 格式透传 quality
    it('jpeg 格式带 quality 参数', async () => {
      await controller.open('https://example.com');
      const wc = latestWebContents();
      (wc.debugger.sendCommand as jest.Mock).mockResolvedValue({ data: 'jpegdata' });
      wc.debugger.isAttached.mockReturnValue(false);

      await controller.screenshot({ format: 'jpeg', quality: 80 });
      expect(wc.debugger.sendCommand).toHaveBeenCalledWith('Page.captureScreenshot', expect.objectContaining({
        format: 'jpeg',
        quality: 80,
      }));
    });
  });

  // info 测试组:标签页管理
  describe('标签页管理', () => {
    // info 测试用例:listTabs 返回空数组(无窗口)
    it('无窗口时 listTabs 返回空数组', async () => {
      const tabs = await controller.listTabs(false);
      expect(tabs).toEqual([]);
    });

    // info 测试用例:open 后 listTabs 包含标签
    it('open 后 listTabs 包含该标签', async () => {
      const { tabId } = await controller.open('https://example.com');
      const tabs = await controller.listTabs(false);
      expect(tabs).toHaveLength(1);
      expect(tabs[0].tabId).toBe(tabId);
    });

    // info 测试用例:switchTab 到不存在的标签抛错
    it('switchTab 到不存在的标签抛错', async () => {
      // info 先 open 创建窗口,再尝试切换到不存在的标签
      await controller.open('https://example.com');
      await expect(controller.switchTab(false, 'missing-tab')).rejects.toThrow('未找到');
    });

    // info 测试用例:closeTab 后标签消失
    it('closeTab 关闭指定标签', async () => {
      const { tabId } = await controller.open('https://example.com');
      await controller.closeTab(false, tabId);
      const tabs = await controller.listTabs(false);
      expect(tabs).toHaveLength(0);
    });
  });

  // info 测试组:reset
  describe('reset', () => {
    // info 测试用例:reset 关闭所有窗口
    it('reset 无参数关闭所有窗口', async () => {
      await controller.open('https://example.com');
      await controller.open('https://example.org', { privateMode: true });
      expect(createdWindows.length).toBe(2);

      await controller.reset();
      const allClosed = createdWindows.every(
        (w) => w.close.mock.calls.length > 0,
      );
      expect(allClosed).toBe(true);
    });

    // info 测试用例:reset 指定 privateMode 关闭对应窗口
    it('reset privateMode=true 仅关闭隐私窗口', async () => {
      await controller.open('https://example.com');
      await controller.open('https://example.org', { privateMode: true });
      expect(createdWindows.length).toBe(2);

      await controller.reset(true);
      // info 隐私窗口已关闭,普通窗口保留
      expect(await controller.listTabs(false)).toHaveLength(1);
      expect(await controller.listTabs(true)).toHaveLength(0);
    });
  });

  // info 测试组:dispose
  describe('dispose', () => {
    // info 测试用例:dispose 后无残留窗口
    it('dispose 清理全部窗口', async () => {
      await controller.open('https://example.com');
      await controller.open('https://example.org', { privateMode: true });

      await controller.dispose();
      expect(await controller.listTabs(false)).toHaveLength(0);
      expect(await controller.listTabs(true)).toHaveLength(0);
    });
  });
});
