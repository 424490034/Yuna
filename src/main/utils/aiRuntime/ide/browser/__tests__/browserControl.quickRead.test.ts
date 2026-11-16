// info 快速读卡死页面探测测试：三秒 fail-fast、正常页不误杀、reload 恢复与取消不泄漏

import { EventEmitter } from 'node:events';

/** 子窗口查询 mock */
const getChildWindowMock = jest.fn<unknown, [string, string]>();
/** 窗口查询 mock */
const getWindowByIdMock = jest.fn<unknown, [string]>();
/** 目标页面解析 mock */
const resolveTargetMock = jest.fn<unknown, [unknown]>();
/** 页面独立探针 mock */
const probeTargetMock = jest.fn<Promise<boolean>, [unknown, number]>();

jest.mock('../../../../routerWin/ide/yunaAppWindow', () => ({
  getYunaChildWindow: (...args: [string, string]) => getChildWindowMock(...args),
  getYunaWindowById: (...args: [string]) => getWindowByIdMock(...args),
}));

jest.mock('../playwrightPageResolver', () => ({
  normalizeUrlKey: (raw: string) => raw,
  resolveTargetWebContents: (ref: unknown) => resolveTargetMock(ref),
  probeTargetWebContents: (target: unknown, timeoutMs: number) =>
    probeTargetMock(target, timeoutMs),
}));

import {
  awaitBrowserCommandResult,
  dispatchBrowserControl,
  disposeBrowserCommandChannel,
  getBrowserStaleTargetReason,
  resolveBrowserCommandResult,
} from '../browserControl';

/** 事件发射器替身 */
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
}

/** 命令发送 mock */
const sendMock = jest.fn<unknown, [string, unknown]>();

/** 构造浏览器窗口与宿主 webContents */
function makeWindow(): { window: FakeEmitter; webContents: FakeEmitter } {
  const webContents = Object.assign(new FakeEmitter(), { id: 7, send: sendMock });
  const window = Object.assign(new FakeEmitter(), {
    webContents,
    isDestroyed: () => false,
  });
  return { window, webContents };
}

/** 读取最后一次命令载荷 */
function lastCommand(): { commandId?: unknown; type?: unknown } {
  const payload = sendMock.mock.calls.at(-1)?.[1];
  return payload && typeof payload === 'object'
    ? (payload as { commandId?: unknown; type?: unknown })
    : {};
}

describe('browserControl 快速读无响应探测', () => {
  /** 失败日志替身（避免预期内的陈旧标记日志污染输出） */
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    getChildWindowMock.mockReset();
    getWindowByIdMock.mockReset();
    resolveTargetMock.mockReset();
    probeTargetMock.mockReset();
    sendMock.mockReset();
    resolveTargetMock.mockReturnValue({ id: 9 });
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    disposeBrowserCommandChannel();
    warnSpy.mockRestore();
    jest.useRealTimers();
  });

  it('无响应页面三秒内 fail-fast 并返回 unresponsive 分类', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    probeTargetMock.mockResolvedValue(false);

    const pending = awaitBrowserCommandResult('host-1', { type: 'readPage' });
    await jest.advanceTimersByTimeAsync(3_000);
    const result = await pending;
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('unresponsive');
    expect(result.error).toContain('reload');
    expect(result.error).toContain('navigate');
    expect(resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true })).toBe(
      false,
    );
  });

  it('探针确认页面仍应答时慢读取不被误杀', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    probeTargetMock.mockResolvedValue(true);

    let settled = false;
    const pending = awaitBrowserCommandResult('host-1', { type: 'readPage' }).then((result) => {
      settled = true;
      return result;
    });
    await jest.advanceTimersByTimeAsync(3_000);
    expect(settled).toBe(false);
    expect(
      resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true, result: 'ok' }),
    ).toBe(true);
    await expect(pending).resolves.toEqual({ ok: true, result: 'ok' });
  });

  it('reload 解除隔离后读取恢复', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    probeTargetMock.mockResolvedValue(false);

    const blocked = awaitBrowserCommandResult('host-1', { type: 'readPage' });
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(blocked).resolves.toMatchObject({ errorCode: 'unresponsive' });

    const reload = awaitBrowserCommandResult('host-1', { type: 'reload' });
    expect(lastCommand().type).toBe('reload');
    resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true });
    await expect(reload).resolves.toMatchObject({ ok: true });

    const recovered = awaitBrowserCommandResult('host-1', { type: 'readPage' });
    expect(lastCommand().type).toBe('readPage');
    resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true, result: 'ok' });
    await expect(recovered).resolves.toMatchObject({ ok: true, result: 'ok' });
  });

  it('即发即忘的 navigate 也能解除隔离', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    probeTargetMock.mockResolvedValue(false);

    const blocked = awaitBrowserCommandResult('host-1', { type: 'readPage' });
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(blocked).resolves.toMatchObject({ errorCode: 'unresponsive' });

    expect(dispatchBrowserControl('host-1', { type: 'navigate', target: 'example.com' })).toBe(
      true,
    );
    const recovered = awaitBrowserCommandResult('host-1', { type: 'readPage' });
    expect(lastCommand().type).toBe('readPage');
    resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true, result: 'ok' });
    await expect(recovered).resolves.toMatchObject({ ok: true, result: 'ok' });
  });

  it('隔离状态下再次读取无需等待直接失败，关闭清理不残留', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    probeTargetMock.mockResolvedValue(false);

    const blocked = awaitBrowserCommandResult('host-1', { type: 'screenshotPage' });
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(blocked).resolves.toMatchObject({ errorCode: 'unresponsive' });

    const fastFail = await awaitBrowserCommandResult('host-1', { type: 'readPage' });
    expect(fastFail.errorCode).toBe('unresponsive');

    disposeBrowserCommandChannel();
    getChildWindowMock.mockReturnValue(null);
    const afterDispose = await awaitBrowserCommandResult('host-1', { type: 'readPage' });
    expect(afterDispose.errorCode).toBe('no-window');
  });

  it('stale blank 标签在恢复前快速失败，reload 后恢复', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    resolveTargetMock.mockReturnValue({ id: 9, getURL: () => 'about:blank' });
    probeTargetMock.mockResolvedValue(false);

    const blocked = awaitBrowserCommandResult('host-1', { type: 'readPage', tabId: 'tab-1' });
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(blocked).resolves.toMatchObject({ errorCode: 'unresponsive' });
    expect(getBrowserStaleTargetReason('host-1', 'tab-1')).toContain('about:blank');

    sendMock.mockClear();
    const fastFail = await awaitBrowserCommandResult('host-1', {
      type: 'readPage',
      tabId: 'tab-1',
    });
    expect(fastFail.errorCode).toBe('stale-target');
    expect(fastFail.error).toContain('reload');
    expect(sendMock).not.toHaveBeenCalled();

    const reload = awaitBrowserCommandResult('host-1', { type: 'reload', tabId: 'tab-1' });
    resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true });
    await expect(reload).resolves.toMatchObject({ ok: true });
    expect(getBrowserStaleTargetReason('host-1', 'tab-1')).toBeUndefined();

    const recovered = awaitBrowserCommandResult('host-1', { type: 'readPage', tabId: 'tab-1' });
    resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true, result: 'ok' });
    await expect(recovered).resolves.toMatchObject({ ok: true, result: 'ok' });
  });

  it('回执声明标签不存在时标记陈旧，closeTab 关闭后清除', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);

    const gone = awaitBrowserCommandResult('host-1', { type: 'readPage', tabId: 'tab-2' });
    resolveBrowserCommandResult({
      commandId: lastCommand().commandId,
      ok: false,
      error: 'browser-tab-not-found: tab-2',
    });
    await expect(gone).resolves.toMatchObject({ ok: false, errorCode: 'rejected' });
    expect(getBrowserStaleTargetReason('host-1', 'tab-2')).toContain('no longer usable');

    const close = awaitBrowserCommandResult('host-1', { type: 'closeTab', tabId: 'tab-2' });
    resolveBrowserCommandResult({ commandId: lastCommand().commandId, ok: true });
    await expect(close).resolves.toMatchObject({ ok: true });
    expect(getBrowserStaleTargetReason('host-1', 'tab-2')).toBeUndefined();
  });
});
