// info 浏览器指标测试：打开/截图/observe 计数、fail-fast 分类、孤儿回读、
// info observability span 属性与「无隐私页面内容」约束，含 S5 场景前后对比

import { EventEmitter } from 'node:events';
import type { Tracer } from '@opentelemetry/api';

/** 子窗口查询 mock */
const getChildWindowMock = jest.fn<unknown, [string, string]>();
/** 宿主窗口查询 mock */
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
  disposeBrowserCommandChannel,
  getBrowserCommandMetrics,
  resolveBrowserCommandResult,
} from '../browserControl';
import {
  getBrowserMetricsSnapshot,
  recordBrowserOperationMetric,
  resetBrowserMetrics,
} from '../browserMetrics';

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

  emit(event: string, ...args: unknown[]): boolean {
    return this.emitter.emit(event, ...args);
  }
}

/** 命令发送 mock */
const sendMock = jest.fn<unknown, [string, unknown]>();

/** 构造浏览器窗口替身 */
function makeWindow(id = 7): { window: FakeEmitter; webContents: FakeEmitter } {
  const webContents = Object.assign(new FakeEmitter(), { id, send: sendMock });
  const window = Object.assign(new FakeEmitter(), {
    webContents,
    isDestroyed: () => false,
  });
  return { window, webContents };
}

/** 读取最近一次命令 id */
function lastCommandId(): string {
  const payload = sendMock.mock.calls.at(-1)?.[1];
  return payload && typeof payload === 'object'
    ? String((payload as { commandId?: unknown }).commandId ?? '')
    : '';
}

/** 结算最近一次命令 */
function reply(params: { ok: boolean; result?: unknown; error?: string }): boolean {
  return resolveBrowserCommandResult({ commandId: lastCommandId(), ...params });
}

describe('浏览器命令指标', () => {
  /** 失败日志替身（隔离/陈旧标记属预期日志） */
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    resetBrowserMetrics();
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

  it('成功打开/截图/observe 计数并记录延迟，且不携带页面内容', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);

    const open = awaitBrowserCommandResult('host-m', {
      type: 'navigate',
      target: 'http://127.0.0.1:3010/private?token=abc',
    });
    await jest.advanceTimersByTimeAsync(15);
    reply({ ok: true, result: { url: 'http://127.0.0.1:3010/private' } });
    await expect(open).resolves.toMatchObject({ ok: true });

    const shot = awaitBrowserCommandResult('host-m', { type: 'screenshotPage' });
    await jest.advanceTimersByTimeAsync(10);
    reply({ ok: true, result: { path: 'shot.png' } });
    await expect(shot).resolves.toMatchObject({ ok: true });

    const observe = awaitBrowserCommandResult('host-m', { type: 'readPage' });
    await jest.advanceTimersByTimeAsync(20);
    reply({ ok: true, result: { text: 'secret-page-body', title: 'Secret Page' } });
    await expect(observe).resolves.toMatchObject({ ok: true });

    const metrics = getBrowserCommandMetrics();
    expect(metrics.operations.open).toMatchObject({ count: 1, ok: 1, failFast: 0 });
    expect(metrics.operations.screenshot).toMatchObject({ count: 1, ok: 1, failFast: 0 });
    expect(metrics.operations.observe).toMatchObject({ count: 1, ok: 1, failFast: 0 });
    expect(metrics.operations.open.lastMs).toBeGreaterThanOrEqual(15);
    expect(metrics.operations.observe.lastMs).toBeGreaterThanOrEqual(20);
    expect(metrics.failFast.total).toBe(0);
    expect(metrics.orphans).toEqual({
      total: 0,
      staleTargets: 0,
      unresponsiveTargets: 0,
      pendingCommands: 0,
      windowBindings: 0,
    });
    const serialized = JSON.stringify(metrics);
    expect(serialized).not.toContain('secret-page-body');
    expect(serialized).not.toContain('Secret Page');
    expect(serialized).not.toContain('private');
    expect(serialized).not.toContain('token');
  });

  it('fail-fast 按固定分类计数，错误正文不进入指标', async () => {
    getChildWindowMock.mockReturnValue(null);
    await expect(
      awaitBrowserCommandResult('host-f', { type: 'readPage' }),
    ).resolves.toMatchObject({ errorCode: 'no-window' });

    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    resolveTargetMock.mockReturnValue({ id: 9, getURL: () => 'about:blank' });
    probeTargetMock.mockResolvedValue(false);

    const stuck = awaitBrowserCommandResult('host-f', { type: 'readPage', tabId: 'blank-1' });
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(stuck).resolves.toMatchObject({ errorCode: 'unresponsive' });

    await expect(
      awaitBrowserCommandResult('host-f', { type: 'readPage', tabId: 'blank-1' }),
    ).resolves.toMatchObject({ errorCode: 'stale-target' });

    probeTargetMock.mockResolvedValue(true);
    const first = awaitBrowserCommandResult('host-f', { type: 'readPage', tabId: 'busy-1' });
    await expect(
      awaitBrowserCommandResult('host-f', { type: 'readPage', tabId: 'busy-1' }),
    ).resolves.toMatchObject({ errorCode: 'busy' });
    const secretError = 'selector-not-found: secret-page-token';
    reply({ ok: false, error: secretError });
    await expect(first).resolves.toMatchObject({ errorCode: 'rejected', error: secretError });

    const metrics = getBrowserCommandMetrics();
    expect(metrics.failFast.byReason).toMatchObject({
      'no-window': 1,
      unresponsive: 1,
      'stale-target': 1,
      busy: 1,
      rejected: 1,
    });
    expect(metrics.failFast.total).toBe(5);
    expect(metrics.orphans.total).toBe(1);
    expect(JSON.stringify(metrics)).not.toContain('secret-page-token');
  });

  it('孤儿数可回读，恢复后归零，未结算命令单独计数', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    resolveTargetMock.mockReturnValue({ id: 9, getURL: () => 'about:blank' });
    probeTargetMock.mockResolvedValue(false);

    const stuck = awaitBrowserCommandResult('host-o', { type: 'readPage', tabId: 'tab-o' });
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(stuck).resolves.toMatchObject({ errorCode: 'unresponsive' });
    expect(getBrowserCommandMetrics().orphans).toMatchObject({
      total: 1,
      staleTargets: 1,
      unresponsiveTargets: 1,
      pendingCommands: 0,
    });

    const reload = awaitBrowserCommandResult('host-o', { type: 'reload', tabId: 'tab-o' });
    reply({ ok: true });
    await expect(reload).resolves.toMatchObject({ ok: true });
    expect(getBrowserCommandMetrics().orphans).toMatchObject({
      total: 0,
      staleTargets: 0,
      unresponsiveTargets: 0,
    });

    probeTargetMock.mockResolvedValue(true);
    const pending = awaitBrowserCommandResult('host-o', { type: 'readPage', tabId: 'tab-p' });
    expect(getBrowserCommandMetrics().orphans.pendingCommands).toBe(1);
    reply({ ok: true, result: 'ok' });
    await expect(pending).resolves.toMatchObject({ ok: true });
    expect(getBrowserCommandMetrics().orphans.pendingCommands).toBe(0);
  });

  it('observability span 只写入固定分类与数值', () => {
    const attributes: Record<string, unknown> = {};
    const statuses: unknown[] = [];
    const span = {
      setAttribute: (key: string, value: unknown) => {
        attributes[key] = value;
        return span;
      },
      setStatus: (status: unknown) => {
        statuses.push(status);
        return span;
      },
      end: jest.fn(),
    };
    const startSpan = jest.fn(() => span);
    const tracer = { startSpan } as unknown as Tracer;

    recordBrowserOperationMetric({
      operation: 'observe',
      ok: false,
      durationMs: 3_000,
      reason: 'unresponsive',
      tracer,
    });

    expect(startSpan).toHaveBeenCalledWith('browser.operation');
    expect(attributes).toEqual({
      'browser.operation': 'observe',
      'browser.outcome': 'fail-fast',
      'browser.duration_ms': 3_000,
      tags: 'Browser',
      'browser.fail_fast_reason': 'unresponsive',
    });
    expect(statuses).toEqual([{ code: 2, message: 'unresponsive' }]);
    expect(span.end).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(attributes)).not.toContain('secret');
  });

  it('S5 场景前后快照可直接做差对比', async () => {
    const { window } = makeWindow();
    getChildWindowMock.mockReturnValue(window);
    const before = getBrowserCommandMetrics();

    const open = awaitBrowserCommandResult('host-s5', { type: 'navigate' });
    reply({ ok: true });
    await open;
    const shot = awaitBrowserCommandResult('host-s5', { type: 'screenshotPage' });
    reply({ ok: true });
    await shot;
    const observe = awaitBrowserCommandResult('host-s5', { type: 'readPage' });
    reply({ ok: true, result: 'ok' });
    await observe;

    const after = getBrowserCommandMetrics();
    expect(after.since).toBe(before.since);
    expect(after.operations.open.count - before.operations.open.count).toBe(1);
    expect(after.operations.screenshot.count - before.operations.screenshot.count).toBe(1);
    expect(after.operations.observe.count - before.operations.observe.count).toBe(1);
    expect(after.failFast.total - before.failFast.total).toBe(0);
    expect(after.orphans.total).toBe(0);
    // info 纯指标快照按操作类别独立统计，不混入窗口命令计数
    expect(getBrowserMetricsSnapshot().operations.command.count).toBe(before.operations.command.count);
  });
});
