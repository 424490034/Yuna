/**
 * @jest-environment node
 */
// info 浏览器窗口启动复用测试：已运行实例复用、并发冷启动只拉起一次、
// info 失败回退明确且不粘连失败结果；electron 与窗口注册表均 mock

jest.mock('electron', () => ({
  webContents: {
    getAllWebContents: jest.fn(() => []),
  },
}));

const getChildWindowMock = jest.fn<unknown, [string, string]>(() => null);
const openBrowserWindowMock = jest.fn((_hostKey: string, _url?: string) => 'created' as const);
jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaChildWindow: (...args: [string, string]) => getChildWindowMock(...args),
  openYunaBrowserWindow: (hostKey: string, url?: string) =>
    openBrowserWindowMock(hostKey, url),
}));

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
import { ensureYunaBrowserWindowReady } from '../browserEnsure';

/** 构造 webview mock（归属宿主 webContents id = 900） */
const makeWebview = (): unknown => ({
  id: 1,
  isDestroyed: () => false,
  getType: () => 'webview',
  getURL: () => 'https://example.com/',
  hostWebContents: { id: 900, isDestroyed: () => false },
});

/** 构造浏览器子窗口 mock */
const makeBrowserWin = (): unknown => ({
  isDestroyed: () => false,
  webContents: { id: 900 },
});

describe('ensureYunaBrowserWindowReady 启动复用', () => {
  beforeEach(() => {
    getChildWindowMock.mockReset();
    openBrowserWindowMock.mockReset();
    replayConfigMock.mockReset();
    dispatchControlMock.mockReset();
    (webContents.getAllWebContents as jest.Mock).mockReset();
  });

  it('已运行实例直接复用，不重复拉起也不重放配置', async () => {
    getChildWindowMock.mockReturnValue(makeBrowserWin());
    (webContents.getAllWebContents as jest.Mock).mockReturnValue([makeWebview()]);

    const result = await ensureYunaBrowserWindowReady('host-1', {
      initialUrl: 'https://example.com/',
    });

    expect(result).toEqual({ ok: true, opened: false, hasWebview: true });
    expect(openBrowserWindowMock).not.toHaveBeenCalled();
    expect(replayConfigMock).not.toHaveBeenCalled();
  });

  it('同一宿主并发冷启动只拉起一次窗口并共享就绪结果', async () => {
    let created = false;
    getChildWindowMock.mockImplementation(() => (created ? makeBrowserWin() : null));
    openBrowserWindowMock.mockImplementation(() => {
      created = true;
      return 'created';
    });
    (webContents.getAllWebContents as jest.Mock).mockImplementation(() =>
      created ? [makeWebview()] : [],
    );

    const [first, second] = await Promise.all([
      ensureYunaBrowserWindowReady('host-1', { initialUrl: 'example.com' }),
      ensureYunaBrowserWindowReady('host-1', { initialUrl: 'other.example.com' }),
    ]);

    expect(openBrowserWindowMock).toHaveBeenCalledTimes(1);
    expect(openBrowserWindowMock).toHaveBeenCalledWith('host-1', 'https://example.com');
    expect(replayConfigMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ ok: true, opened: true, hasWebview: true });
    expect(second).toEqual({ ok: true, opened: true, hasWebview: true });
  });

  it('开窗失败给出阶段明确错误，下一次调用可重试而不是复用失败结果', async () => {
    let created = false;
    let failOpen = true;
    getChildWindowMock.mockImplementation(() => (created ? makeBrowserWin() : null));
    openBrowserWindowMock.mockImplementation(() => {
      if (failOpen) {
        throw new Error('boom');
      }
      created = true;
      return 'created';
    });
    (webContents.getAllWebContents as jest.Mock).mockImplementation(() =>
      created ? [makeWebview()] : [],
    );

    const failed = await ensureYunaBrowserWindowReady('host-1', { initialUrl: 'example.com' });
    expect(failed.ok).toBe(false);
    expect(failed.error).toContain('browser-window-open-failed');
    expect(failed.error).toContain('boom');

    failOpen = false;
    const retried = await ensureYunaBrowserWindowReady('host-1', { initialUrl: 'example.com' });
    expect(retried).toEqual({ ok: true, opened: true, hasWebview: true });
    expect(openBrowserWindowMock).toHaveBeenCalledTimes(2);
  });

  it('并发冷启动失败时只尝试一次开窗', async () => {
    getChildWindowMock.mockReturnValue(null);
    openBrowserWindowMock.mockImplementation(() => {
      throw new Error('launch failed');
    });

    const results = await Promise.all([
      ensureYunaBrowserWindowReady('host-1'),
      ensureYunaBrowserWindowReady('host-1'),
    ]);

    expect(openBrowserWindowMock).toHaveBeenCalledTimes(1);
    expect(results.every((item) => !item.ok)).toBe(true);
    expect(results.every((item) => item.error?.includes('launch failed'))).toBe(true);
  });
});
