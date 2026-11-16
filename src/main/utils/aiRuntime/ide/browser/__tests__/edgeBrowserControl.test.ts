/**
 * @jest-environment node
 */
// info Edge 动作执行器测试：动作分派、读页文本规范化、诚实失败与 CDP 上传分支

/** 调试器是否已被其他会话占用 */
let mockDebuggerAttached = false;

/** 受控视图 webContents（上传分支注入 debugger 能力） */
const mockDebugger = {
  attach: jest.fn(),
  detach: jest.fn(),
  isAttached: (): boolean => mockDebuggerAttached,
  sendCommand: jest.fn(async (command: string): Promise<unknown> => {
    if (command === 'DOM.getDocument') {
      return { root: { nodeId: 1 } };
    }
    if (command === 'DOM.querySelector') {
      return { nodeId: 7 };
    }
    return {};
  }),
};

/** 受控 webContents：默认 DevTools 未打开 */
let mockDevToolsOpen = false;
const mockWebContents = {
  isDevToolsOpened: (): boolean => mockDevToolsOpen,
  debugger: mockDebugger,
  reload: jest.fn(),
  stop: jest.fn(),
  navigationHistory: {
    canGoBack: (): boolean => false,
    canGoForward: (): boolean => false,
    goBack: jest.fn(),
    goForward: jest.fn(),
  },
};

/** 执行脚本返回值（各用例覆盖） */
let mockScriptResult: unknown = { ok: true };

/** 存活视图 id 列表（默认一个标签页） */
let mockTabIds: string[] = ['tab-1'];

const mockExecuteJs = jest.fn(async (): Promise<unknown> => mockScriptResult);
const mockResolveTab = jest.fn(
  (_win: unknown, tabId?: string): string | undefined => tabId ?? 'tab-1',
);
const mockSnapshot = jest.fn(() => ({
  tabId: 'tab-1',
  url: 'https://example.com/',
  title: 'Example',
  loading: false,
  canGoBack: false,
  canGoForward: false,
}));

/** 加载稳定等待的调用记录（断言预等待语义） */
const mockWaitSettled = jest.fn(
  async (_tabId: string, _timeoutMs: number): Promise<boolean> => true,
);

jest.mock('../../../agents/edge/edgeIpc/edgeWebViewHost', () => ({
  captureEdgeViewScreenshot: async () => ({
    dataUrl: 'data:image/png;base64,AAA',
    width: 800,
    height: 600,
  }),
  executeEdgeViewJavaScript: () => mockExecuteJs(),
  getActiveEdgeViewTabId: () => 'tab-1',
  getEdgeViewSnapshot: () => mockSnapshot(),
  getEdgeViewWebContents: () => mockWebContents,
  listEdgeViewTabIds: () => mockTabIds,
  navigateEdgeView: async () => undefined,
  resolveEdgeViewTabId: (win: unknown, tabId?: string) =>
    mockResolveTab(win, tabId),
  waitEdgeViewLoadSettled: (tabId: string, timeoutMs: number) =>
    mockWaitSettled(tabId, timeoutMs),
}));

import type { BrowserWindow } from 'electron';

import {
  executeEdgeBrowserAction,
  executeEdgeNavigationAction,
  normalizeEdgeNavigateTarget,
  resolveActionTabId,
} from '../edgeBrowserControl';

/** 受控窗口（仅作为命名标识传入） */
const mockWin = {
  isDestroyed: (): boolean => false,
} as unknown as BrowserWindow;

beforeEach(() => {
  mockScriptResult = { ok: true };
  mockDevToolsOpen = false;
  mockDebuggerAttached = false;
  mockTabIds = ['tab-1'];
  jest.clearAllMocks();
});

describe('导航目标归一', () => {
  it('裸域名补 https', () => {
    expect(normalizeEdgeNavigateTarget('example.com')).toBe(
      'https://example.com',
    );
  });

  it('已带协议原样保留', () => {
    expect(normalizeEdgeNavigateTarget('https://a.dom/x?y=1')).toBe(
      'https://a.dom/x?y=1',
    );
  });

  it('自然语言搜索词走 Bing', () => {
    expect(normalizeEdgeNavigateTarget('weather today')).toBe(
      'https://www.bing.com/search?q=weather%20today',
    );
  });

  it('本地路径按搜索词处理', () => {
    expect(normalizeEdgeNavigateTarget('C:\\tmp\\a.html')).toContain(
      'https://www.bing.com/search?q=',
    );
  });

  it('空串回退空白页', () => {
    expect(normalizeEdgeNavigateTarget('  ')).toBe('about:blank');
  });
});

describe('动作执行', () => {
  it('无标签页时诚实失败', async () => {
    mockTabIds = [];
    mockResolveTab.mockImplementationOnce(() => undefined);
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'readPage',
    });
    expect(result).toEqual({
      ok: false,
      error: expect.stringContaining('edge-browser-no-tab'),
    });
  });

  it('读页返回规范化的正文与元信息', async () => {
    mockScriptResult = {
      ok: true,
      url: 'https://example.com/',
      title: 'Example',
      lang: 'zh-CN',
      selector: null,
      metaDescription: 'desc',
      text: '标题\n\n\n\n正文   内容',
      totalTextLength: 20,
      headings: ['标题'],
      links: [{ text: 'a', href: '/a' }],
    };
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'readPage',
      maxChars: 1000,
    });
    expect(result.ok).toBe(true);
    const payload = (result as { ok: true; result: Record<string, unknown> })
      .result;
    expect(payload.text).toBe('标题\n\n正文 内容');
    expect(payload.headings).toEqual(['标题']);
    expect(payload).not.toHaveProperty('html');
  });

  it('读页 includeHtml 时回传 html', async () => {
    mockScriptResult = { ok: true, text: 'x', html: '<div>x</div>' };
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'readPage',
      includeHtml: true,
    });
    const payload = (result as { ok: true; result: Record<string, unknown> })
      .result;
    expect(payload.html).toBe('<div>x</div>');
  });

  it('脚本内 ok=false 时透出错误文案', async () => {
    mockScriptResult = { ok: false, error: 'Selector did not match any element.' };
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'clickElement',
      selector: '#missing',
    });
    expect(result).toEqual({
      ok: false,
      error: 'Selector did not match any element.',
    });
  });

  it('截图为空时诚实失败', async () => {
    const host = jest.requireMock<{
      captureEdgeViewScreenshot: () => Promise<unknown>;
    }>('../../../agents/edge/edgeIpc/edgeWebViewHost');
    host.captureEdgeViewScreenshot = async () => null;
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'screenshotPage',
    });
    expect(result).toEqual({ ok: false, error: 'screenshot-unavailable' });
  });

  it('未知动作返回 unsupported', async () => {
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'noSuchAction',
    });
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: string }).error).toContain(
      'unsupported-edge-action',
    );
  });

  it('默认动作超时统一为 20s', async () => {
    await executeEdgeBrowserAction(mockWin, { action: 'readPage' });
    expect(mockWaitSettled).toHaveBeenCalledWith('tab-1', 20_000);
  });

  it('waitForSelector 不做加载预等待（避免两段超时叠加）', async () => {
    mockScriptResult = { ok: true, visible: true };
    await executeEdgeBrowserAction(mockWin, {
      action: 'waitForSelector',
      selector: '#a',
    });
    expect(mockWaitSettled).not.toHaveBeenCalled();
  });

  it('上传文件在 DevTools 打开时诚实失败', async () => {
    mockDevToolsOpen = true;
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'uploadFile',
      selector: 'input[type=file]',
      filePath: 'C:\\tmp\\a.txt',
    });
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: string }).error).toContain(
      'upload-file-unavailable',
    );
    expect(mockDebugger.attach).not.toHaveBeenCalled();
  });

  it('调试器已被占用时诚实失败且不重复 attach', async () => {
    mockDebuggerAttached = true;
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'uploadFile',
      selector: 'input[type=file]',
      filePath: 'C:\\tmp\\a.txt',
    });
    expect(result.ok).toBe(false);
    expect((result as { ok: false; error: string }).error).toContain(
      'upload-file-unavailable',
    );
    expect(mockDebugger.attach).not.toHaveBeenCalled();
  });

  it('上传文件经 CDP 定位节点并注入路径后解绑', async () => {
    const result = await executeEdgeBrowserAction(mockWin, {
      action: 'uploadFile',
      selector: 'input[type=file]',
      filePath: 'C:\\tmp\\a.txt',
    });
    expect(result).toEqual({
      ok: true,
      result: {
        selector: 'input[type=file]',
        filePath: 'C:\\tmp\\a.txt',
        uploaded: true,
      },
    });
    expect(mockDebugger.attach).toHaveBeenCalledWith('1.3');
    expect(mockDebugger.sendCommand).toHaveBeenCalledWith('DOM.getDocument', {
      depth: 0,
    });
    expect(mockDebugger.sendCommand).toHaveBeenCalledWith(
      'DOM.setFileInputFiles',
      { files: ['C:\\tmp\\a.txt'], nodeId: 7 },
    );
    expect(mockDebugger.detach).toHaveBeenCalled();
  });
});

describe('导航动作', () => {
  it('无历史时后退诚实失败', async () => {
    const result = await executeEdgeNavigationAction(mockWin, {
      action: 'goBack',
    });
    expect(result).toEqual({
      ok: false,
      error: 'no-history-entry-to-go-back',
    });
  });

  it('前进导航在无历史时诚实失败', async () => {
    const result = await executeEdgeNavigationAction(mockWin, {
      action: 'goForward',
    });
    expect(result).toEqual({
      ok: false,
      error: 'no-history-entry-to-go-forward',
    });
  });

  it('新标签页导航由调用方处理', async () => {
    const result = await executeEdgeNavigationAction(mockWin, {
      action: 'navigate',
      url: 'example.com',
      newTab: true,
    });
    expect(result).toEqual({
      ok: false,
      error: 'navigate-new-tab-handled-by-caller',
    });
  });
});

describe('标签页解析', () => {
  it('显式 tabId 优先', () => {
    expect(resolveActionTabId(mockWin, 'tab-x')).toBe('tab-x');
  });

  it('缺省回退活动标签页', () => {
    expect(resolveActionTabId(mockWin)).toBe('tab-1');
  });
});
