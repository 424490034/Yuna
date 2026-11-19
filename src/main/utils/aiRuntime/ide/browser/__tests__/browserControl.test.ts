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
  getBrowserControlDiagnostics,
  resolveBrowserCommandResult,
} from '../browserControl';
import {
  readBrowserCommandMetrics,
  resetBrowserCommandMetrics,
} from '../browserMetricsCore';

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

/** 构造浏览器窗口替身（可指定 webContents id 模拟窗口重建） */
function makeWindow(id = 7): { window: FakeEmitter; webContents: FakeEmitter } {
  const webContents = Object.assign(new FakeEmitter(), { id, send: sendMock });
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
  /** 失败日志替身（部分用例会断言其调用） */
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    getChildWindowMock.mockReset();
    getWindowByIdMock.mockReset();
    sendMock.mockReset();
    resetBrowserCommandMetrics();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    disposeBrowserCommandChannel();
    warnSpy.mockRestore();
    jest.useRealTimers();
  });

  it('窗口未打开时返回 no-window 分类', async () => {
    getChildWindowMock.mockReturnValue(null);
    const result = await awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });
    expect(result).toMatchObject({ ok: false, errorCode: 'no-window' });
  });

  it('每次命令派发只登记一条指标', async () => {
    getChildWindowMock.mockReturnValue(null);
    await awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });
    const metrics = readBrowserCommandMetrics();
    expect(metrics.total).toBe(1);
    expect(metrics.failed).toBe(1);
    expect(metrics.byError).toEqual({ 'no-window': 1 });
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

  it('100 次开/关/取消后不残留待回执、窗口绑定或陈旧标签', async () => {
    for (let index = 0; index < 100; index += 1) {
      const { window, webContents } = makeWindow(100 + index);
      getChildWindowMock.mockReturnValue(window);
      const pending = awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });
      const mode = index % 3;
      if (mode === 0) {
        resolveBrowserCommandResult({ commandId: lastCommandId(), ok: true });
        await expect(pending).resolves.toMatchObject({ ok: true });
      } else if (mode === 1) {
        webContents.emit('destroyed');
        await expect(pending).resolves.toMatchObject({
          ok: false,
          errorCode: 'window-destroyed',
        });
      } else {
        disposeBrowserCommandChannel();
        await expect(pending).resolves.toMatchObject({
          ok: false,
          errorCode: 'window-destroyed',
        });
      }
      expect(getBrowserControlDiagnostics()).toEqual({
        pendingCommands: 0,
        windowBindings: 0,
        staleTargets: 0,
        unresponsiveTargets: 0,
        busyTargets: 0,
      });
    }
  });

  it('窗口关闭清理失败时输出日志', async () => {
    const { window, webContents } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });

    webContents.emit('destroyed');
    await expect(pending).resolves.toMatchObject({ errorCode: 'window-destroyed' });
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('browser window cleanup rejected'),
      expect.objectContaining({ hostKey: 'host-1' }),
    );
  });

  it('同一宿主换新窗口时回收旧窗口的挂起命令', async () => {
    const first = makeWindow(7);
    getChildWindowMock.mockReturnValue(first.window);
    const pending = awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });

    const second = makeWindow(8);
    getChildWindowMock.mockReturnValue(second.window);
    const next = awaitBrowserCommandResult('host-1', { type: 'getActiveTab' });

    await expect(pending).resolves.toMatchObject({
      ok: false,
      errorCode: 'window-destroyed',
      error: 'browser-window-replaced',
    });
    resolveBrowserCommandResult({ commandId: lastCommandId(), ok: true });
    await expect(next).resolves.toMatchObject({ ok: true });
  });
});
