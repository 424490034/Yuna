// info busy 标签测试：同一标签不与在途命令排队，错误指名占用者与原因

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

/** 读取最近一次发送的命令 */
function lastCommand(): { commandId?: unknown; type?: unknown } {
  const payload = sendMock.mock.calls.at(-1)?.[1];
  return payload && typeof payload === 'object'
    ? (payload as { commandId?: unknown; type?: unknown })
    : {};
}

/** 读取指定次发送的命令 id（负索引从末尾算） */
function commandIdAt(index: number): string {
  const call = index < 0 ? sendMock.mock.calls.at(index) : sendMock.mock.calls[index];
  const payload = call?.[1];
  if (!payload || typeof payload !== 'object' || !('commandId' in payload)) {
    return '';
  }
  return String((payload as { commandId?: unknown }).commandId ?? '');
}

/** 结算最近一次发送的命令 */
function settleLast(ok = true): void {
  resolveBrowserCommandResult({ commandId: commandIdAt(-1), ok });
}

describe('browserControl busy 标签', () => {
  /** 失败日志替身 */
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    getChildWindowMock.mockReset();
    getWindowByIdMock.mockReset();
    sendMock.mockReset();
    getChildWindowMock.mockReturnValue(makeWindow().window);
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    disposeBrowserCommandChannel();
    warnSpy.mockRestore();
    jest.useRealTimers();
  });

  it('其它调用方占用时立即失败，指名占用命令与调用方', async () => {
    const first = awaitBrowserCommandResult(
      'host-1',
      { type: 'readPage', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:parent' },
    );

    const busy = await awaitBrowserCommandResult(
      'host-1',
      { type: 'clickElement', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:sub' },
    );

    expect(busy).toMatchObject({ ok: false, errorCode: 'busy' });
    expect(busy.error).toContain('caller "agent:parent"');
    expect(busy.error).toContain('readPage');
    expect(busy.error).toContain('use another tab');
    expect(sendMock).toHaveBeenCalledTimes(1);
    expect(getBrowserControlDiagnostics().busyTargets).toBe(1);

    settleLast();
    await expect(first).resolves.toMatchObject({ ok: true });
    expect(getBrowserControlDiagnostics().busyTargets).toBe(0);
  });

  it('调用方自身并发时提示逐次 await，而不是等待其它调用方', async () => {
    const first = awaitBrowserCommandResult(
      'host-1',
      { type: 'readPage', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:parent' },
    );

    const busy = await awaitBrowserCommandResult(
      'host-1',
      { type: 'screenshotPage', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:parent' },
    );

    expect(busy.errorCode).toBe('busy');
    expect(busy.error).toContain('Await each call before starting the next');
    expect(busy.error).not.toContain('another caller');

    settleLast();
    await expect(first).resolves.toMatchObject({ ok: true });
  });

  it('恢复命令不被 busy 拦截，并在结算后释放占用', async () => {
    const first = awaitBrowserCommandResult(
      'host-1',
      { type: 'readPage', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:parent' },
    );
    const firstId = commandIdAt(0);

    const reload = awaitBrowserCommandResult(
      'host-1',
      { type: 'reload', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:parent' },
    );
    expect(lastCommand().type).toBe('reload');
    settleLast();
    await expect(reload).resolves.toMatchObject({ ok: true });

    // info 恢复命令不持有目标占用，原 readPage 仍是占用者
    const stillBusy = await awaitBrowserCommandResult(
      'host-1',
      { type: 'readPage', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:sub' },
    );
    expect(stillBusy.errorCode).toBe('busy');

    resolveBrowserCommandResult({ commandId: firstId, ok: true });
    await expect(first).resolves.toMatchObject({ ok: true });
  });

  it('不同标签互不影响', async () => {
    const first = awaitBrowserCommandResult(
      'host-1',
      { type: 'readPage', tabId: 'tab-1' },
      { timeoutMs: 20_000, owner: 'agent:parent' },
    );
    const firstId = commandIdAt(0);
    const other = awaitBrowserCommandResult(
      'host-1',
      { type: 'readPage', tabId: 'tab-2' },
      { timeoutMs: 20_000, owner: 'agent:parent' },
    );
    const otherId = commandIdAt(1);
    expect(lastCommand().type).toBe('readPage');
    expect(getBrowserControlDiagnostics().busyTargets).toBe(2);

    resolveBrowserCommandResult({ commandId: otherId, ok: true });
    await expect(other).resolves.toMatchObject({ ok: true });
    expect(getBrowserControlDiagnostics().busyTargets).toBe(1);

    resolveBrowserCommandResult({ commandId: firstId, ok: true });
    await expect(first).resolves.toMatchObject({ ok: true });
  });
});
