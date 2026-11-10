/**
 * @jest-environment node
 */
// info 独立浏览器窗口按需自启测试：窗口未开时自动开窗并等待渲染层就绪、
// info 初始目标归一、空白页补导航；electron 与窗口注册表均以 mock 注入

// info mock electron：webContents.getAllWebContents 由用例注入受控列表
jest.mock('electron', () => ({
  webContents: {
    getAllWebContents: jest.fn(() => []),
  },
}));

// info mock 窗口注册表：按 kind==='browser' 返回受控窗口实例
const getChildWindowMock = jest.fn<unknown, [string, string]>(() => null);
const openBrowserWindowMock = jest.fn((_hostKey: string, _url?: string) => 'created' as const);
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaChildWindow: (...args: [string, string]) => getChildWindowMock(...args),
  openYunaBrowserWindow: (hostKey: string, url?: string) =>
    openBrowserWindowMock(hostKey, url),
}));

// info mock 会话配置重放与控制命令派发（避免真实 electron-store 与渲染层通道）
const replayConfigMock = jest.fn(async (_hostKey: string) => {});
jest.mock('../browserConfigCore', () => ({
  replayPersistedBrowserConfigForHost: (hostKey: string) => replayConfigMock(hostKey),
}));
const dispatchControlMock = jest.fn((_hostKey: string, _command: unknown) => true);
jest.mock('../browserControl', () => ({
  dispatchBrowserControl: (hostKey: string, command: unknown) =>
    dispatchControlMock(hostKey, command),
}));

import { webContents } from 'electron';
import {
  ensureYunaBrowserWindowReady,
  normalizeBrowserSeedUrl,
} from '../browserEnsure';

/** 构造 webContents mock（含宿主关联与 URL） */
const makeWc = (
  id: number,
  type: string,
  url: string,
  hostWcId: number | null,
): unknown => ({
  id,
  isDestroyed: () => false,
  getType: () => type,
  getURL: () => url,
  hostWebContents: hostWcId == null ? null : { id: hostWcId, isDestroyed: () => false },
});

/** 构造浏览器子窗口 mock（宿主页面 webContents id = 900） */
const makeBrowserWin = (): unknown => ({
  isDestroyed: () => false,
  webContents: { id: 900 },
});

describe('normalizeBrowserSeedUrl', () => {
  it('显式协议原样保留', () => {
    expect(normalizeBrowserSeedUrl('https://example.com/a?b=1')).toBe(
      'https://example.com/a?b=1',
    );
  });

  it('裸域名补 https 协议', () => {
    expect(normalizeBrowserSeedUrl('example.com/docs')).toBe('https://example.com/docs');
  });

  it('纯文本退化为搜索页', () => {
    expect(normalizeBrowserSeedUrl('playwright 教程')).toBe(
      'https://www.bing.com/search?q=playwright%20%E6%95%99%E7%A8%8B',
    );
  });

  it('Windows 盘符路径不作为协议直载', () => {
    const out = normalizeBrowserSeedUrl('C:\\tmp\\a.html');
    expect(out.startsWith('https://www.bing.com/search?q=')).toBe(true);
  });

  it('空输入返回空串', () => {
    expect(normalizeBrowserSeedUrl('   ')).toBe('');
  });
});

describe('ensureYunaBrowserWindowReady', () => {
  beforeEach(() => {
    getChildWindowMock.mockReset();
    openBrowserWindowMock.mockClear();
    replayConfigMock.mockClear();
    dispatchControlMock.mockClear();
    (webContents.getAllWebContents as jest.Mock).mockReset();
  });

  it('窗口未开时自动开窗并重放配置，渲染层就绪后返回 ok', async () => {
    // info 开窗调用前注册表为空，开窗后按真实语义出现窗口
    getChildWindowMock.mockImplementation(() =>
      openBrowserWindowMock.mock.calls.length > 0 ? makeBrowserWin() : null,
    );
    (webContents.getAllWebContents as jest.Mock).mockImplementation(() => [
      makeWc(1, 'webview', 'https://example.com/', 900),
    ]);
    const result = await ensureYunaBrowserWindowReady('host-1', {
      initialUrl: 'example.com',
    });
    expect(result).toEqual({ ok: true, opened: true, hasWebview: true });
    expect(replayConfigMock).toHaveBeenCalledWith('host-1');
    expect(openBrowserWindowMock).toHaveBeenCalledWith('host-1', 'https://example.com');
  });

  it('窗口已存在但 webview 未就绪时返回窗口就绪且 hasWebview=false', async () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin());
    (webContents.getAllWebContents as jest.Mock).mockImplementation(() => []);
    const result = await ensureYunaBrowserWindowReady('host-1', { timeoutMs: 150 });
    expect(result).toEqual({ ok: true, opened: false, hasWebview: false });
    expect(openBrowserWindowMock).not.toHaveBeenCalled();
  });

  it('窗口已开时不再重复开窗', async () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin());
    (webContents.getAllWebContents as jest.Mock).mockImplementation(() => [
      makeWc(1, 'webview', 'https://example.com/', 900),
    ]);
    const result = await ensureYunaBrowserWindowReady('host-1', {
      initialUrl: 'https://example.com/',
    });
    expect(result).toEqual({ ok: true, opened: false, hasWebview: true });
    expect(openBrowserWindowMock).not.toHaveBeenCalled();
    expect(dispatchControlMock).not.toHaveBeenCalled();
  });

  it('窗口已开且停在空白页时补一次导航', async () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin());
    (webContents.getAllWebContents as jest.Mock).mockImplementation(() => [
      makeWc(1, 'webview', 'about:blank', 900),
    ]);
    const result = await ensureYunaBrowserWindowReady('host-1', {
      initialUrl: 'example.com',
    });
    expect(result).toEqual({ ok: true, opened: false, hasWebview: true });
    expect(dispatchControlMock).toHaveBeenCalledWith('host-1', {
      type: 'navigate',
      target: 'example.com',
    });
  });

  it('非本宿主的 webview 不计入就绪判定但窗口仍视为就绪', async () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin());
    (webContents.getAllWebContents as jest.Mock).mockImplementation(() => [
      makeWc(1, 'webview', 'https://other.example.com/', 901),
    ]);
    const result = await ensureYunaBrowserWindowReady('host-1', { timeoutMs: 150 });
    expect(result).toEqual({ ok: true, opened: false, hasWebview: false });
  });
});
