// info 浏览器命令通道测试：无窗口、超时、拒绝、窗口销毁清理与退出兜底

import { EventEmitter } from 'node:events';

/** 浏览器子窗口解析替身 */
const getChildWindowMock = jest.fn<unknown, [string, string]>();
/** 宿主窗口解析替身 */
const getWindowByIdMock = jest.fn<unknown, [string]>();

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaChildWindow: (...args: [string, string]) => getChildWindowMock(...args),
  getYunaWindowById: (...args: [string]) => getWindowByIdMock(...args),
}));

import {
  awaitBrowserCommandResult,
  disposeBrowserCommandChannel,
  resolveBrowserCommandResult,
} from '../browserControl';

/** 简易事件发射器 */
class FakeEmitter {
  private readonly emitter = new EventEmitter();

  on(event: string, listener: (...args: unknown[]) => void): this {
    this.emitter.on(event, listener);
    return this;
  }

  once(event: string, listener: (...args: unknown[]) => void): this {
    this.emitter.once(event, listener);
    return this;
  }

  removeListener(event: string, listener: (...args: unknown[]) => void): this {
    this.emitter.removeListener(event, listener);
    return this;
  }

  emit(event: string, ...args: unknown[]): boolean {
    return this.emitter.emit(event, ...args);
  }
}

/** 命令发送替身 */
const sendMock = jest.fn<unknown, [string, unknown]>();

/** 构造浏览器窗口替身 */
function makeWindow(): { window: FakeEmitter; webContents: FakeEmitter } {
  const webContents = Object.assign(new FakeEmitter(), { id: 7, send: sendMock });
  const window = Object.assign(new FakeEmitter(), {
    webContents,
    isDestroyed: () => false,
  });
  return { window, webContents };
}

/** 读取最近一次发送的命令 id */
function lastCommandId(): string {
  const payload = sendMock.mock.calls.at(-1)?.[1];
  if (payload && typeof payload === 'object' && 'commandId' in payload) {
    return String((payload as { commandId?: unknown }).commandId ?? '');
  }
  return '';
}

describe('browserControl 命令通道', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    getChildWindowMock.mockReset();
    getWindowByIdMock.mockReset();
    sendMock.mockReset();
  });

  afterEach(() => {
    disposeBrowserCommandChannel();
    jest.useRealTimers();
  });

  it('窗口未打开时返回 no-window 分类', async () => {
    getChildWindowMock.mockReturnValue(null);
    const result = await awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });
    expect(result).toMatchObject({ ok: false, errorCode: 'no-window' });
  });

  it('超时返回 command-timeout 分类', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'readPage' }, 1_000);

    jest.advanceTimersByTime(1_000);
    await expect(pending).resolves.toMatchObject({
      ok: false,
      errorCode: 'command-timeout',
    });
  });

  it('渲染层拒绝返回 rejected 分类并保留原因', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'clickElement' });

    expect(
      resolveBrowserCommandResult({
        commandId: lastCommandId(),
        ok: false,
        error: 'selector-not-found',
      }),
    ).toBe(true);
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: 'selector-not-found',
      errorCode: 'rejected',
    });
  });

  it('窗口销毁时清理该窗口 pending', async () => {
    const { window, webContents } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });

    webContents.emit('destroyed');
    await expect(pending).resolves.toMatchObject({
      ok: false,
      errorCode: 'window-destroyed',
    });
    expect(resolveBrowserCommandResult({ commandId: lastCommandId(), ok: true })).toBe(false);
  });

  it('渲染进程崩溃时按 window-destroyed 清理', async () => {
    const { window, webContents } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'readPage' });

    webContents.emit('render-process-gone');
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: 'browser-render-process-gone',
      errorCode: 'window-destroyed',
    });
  });

  it('主框架导航时清理旧回执等待', async () => {
    const { window, webContents } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });

    webContents.emit('did-start-navigation', {}, '', false, true);
    await expect(pending).resolves.toMatchObject({
      ok: false,
      error: 'browser-window-navigated',
      errorCode: 'window-destroyed',
    });
  });

  it('退出兜底清理全部 pending', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });

    disposeBrowserCommandChannel();
    await expect(pending).resolves.toMatchObject({
      ok: false,
      errorCode: 'window-destroyed',
    });
  });
});
