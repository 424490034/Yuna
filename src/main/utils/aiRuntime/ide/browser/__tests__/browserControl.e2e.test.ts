// info 浏览器控制端到端验收：本地页面全链路、卡死页 fail-fast 与恢复、
// info 取消后无孤儿、重启后指标连续、20 次开关无残留；渲染层用脚本化替身自动回执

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
} from '../browserControl';
import { resetBrowserMetrics } from '../browserMetrics';
import { makeScriptedWindow } from './helpers/browserControlHarness';

describe('浏览器控制端到端验收', () => {
  /** 失败日志替身（隔离/陈旧标记属预期日志） */
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    resetBrowserMetrics();
    getChildWindowMock.mockReset();
    getWindowByIdMock.mockReset();
    resolveTargetMock.mockReset();
    probeTargetMock.mockReset();
    resolveTargetMock.mockReturnValue({ id: 9 });
    warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    disposeBrowserCommandChannel();
    warnSpy.mockRestore();
    jest.useRealTimers();
  });

  it('本地页面：打开 → observe → 截图 → 关闭 全链路通过', async () => {
    const page = makeScriptedWindow(1);
    page.setDelay(20);
    page.setReply('navigate', { ok: true, result: { url: 'http://127.0.0.1:3010/' } });
    page.setReply('readPage', { ok: true, result: 'Example Domain' });
    page.setReply('screenshotPage', { ok: true, result: { path: 'shot.png', width: 1280 } });
    page.setReply('closeTab', { ok: true });
    getChildWindowMock.mockReturnValue(page.window);

    const open = awaitBrowserCommandResult('host-e2e', {
      type: 'navigate',
      target: 'http://127.0.0.1:3010/',
    });
    await jest.advanceTimersByTimeAsync(20);
    await expect(open).resolves.toMatchObject({ ok: true });

    const observe = awaitBrowserCommandResult('host-e2e', { type: 'readPage' });
    await jest.advanceTimersByTimeAsync(20);
    await expect(observe).resolves.toMatchObject({ ok: true, result: 'Example Domain' });

    const shot = awaitBrowserCommandResult('host-e2e', { type: 'screenshotPage' });
    await jest.advanceTimersByTimeAsync(20);
    await expect(shot).resolves.toMatchObject({ ok: true });

    const close = awaitBrowserCommandResult('host-e2e', { type: 'closeTab' });
    await jest.advanceTimersByTimeAsync(20);
    await expect(close).resolves.toMatchObject({ ok: true });

    expect(page.sentTypes).toEqual(['navigate', 'readPage', 'screenshotPage', 'closeTab']);
    const metrics = getBrowserCommandMetrics();
    expect(metrics.operations.open).toMatchObject({ count: 1, ok: 1, failFast: 0 });
    expect(metrics.operations.observe).toMatchObject({ count: 1, ok: 1, failFast: 0 });
    expect(metrics.operations.screenshot).toMatchObject({ count: 1, ok: 1, failFast: 0 });
    expect(metrics.operations.open.lastMs).toBeGreaterThanOrEqual(20);
    expect(metrics.failFast.total).toBe(0);
    expect(metrics.orphans).toMatchObject({ total: 0, pendingCommands: 0, windowBindings: 0 });
  });

  it('卡死页：3s fail-fast 后孤儿可回读，reload 恢复并归零', async () => {
    const page = makeScriptedWindow(2);
    page.setReply('readPage', 'hang');
    getChildWindowMock.mockReturnValue(page.window);
    probeTargetMock.mockResolvedValue(false);

    const stuck = awaitBrowserCommandResult('host-stuck', { type: 'readPage' });
    await jest.advanceTimersByTimeAsync(3_000);
    await expect(stuck).resolves.toMatchObject({ errorCode: 'unresponsive' });
    const blocked = getBrowserCommandMetrics();
    expect(blocked.failFast.byReason.unresponsive).toBe(1);
    expect(blocked.operations.observe.lastMs).toBeGreaterThanOrEqual(3_000);
    expect(blocked.orphans).toMatchObject({ total: 1, unresponsiveTargets: 1 });

    page.setReply('reload', { ok: true });
    page.setDelay(20);
    const reload = awaitBrowserCommandResult('host-stuck', { type: 'reload' });
    await jest.advanceTimersByTimeAsync(20);
    await expect(reload).resolves.toMatchObject({ ok: true });

    page.setReply('readPage', { ok: true, result: 'recovered' });
    page.setDelay(10);
    const recovered = awaitBrowserCommandResult('host-stuck', { type: 'readPage' });
    await jest.advanceTimersByTimeAsync(10);
    await expect(recovered).resolves.toMatchObject({ ok: true, result: 'recovered' });

    const metrics = getBrowserCommandMetrics();
    expect(metrics.operations.observe.count).toBe(2);
    expect(metrics.failFast.total).toBe(1);
    expect(metrics.orphans).toMatchObject({ total: 0, unresponsiveTargets: 0 });
  });

  it('取消：退出清理立即失败且无残留，重启后指标连续', async () => {
    const first = makeScriptedWindow(3);
    first.setReply('readPage', 'hang');
    getChildWindowMock.mockReturnValue(first.window);

    const pending = awaitBrowserCommandResult('host-restart', { type: 'readPage' });
    expect(getBrowserCommandMetrics().orphans.pendingCommands).toBe(1);
    disposeBrowserCommandChannel();
    await expect(pending).resolves.toMatchObject({ errorCode: 'window-destroyed' });
    await jest.advanceTimersByTimeAsync(0);
    expect(getBrowserCommandMetrics().orphans.pendingCommands).toBe(0);
    expect(getBrowserCommandMetrics().failFast.byReason['window-destroyed']).toBe(1);

    const before = getBrowserCommandMetrics();
    const second = makeScriptedWindow(4);
    second.setDelay(5);
    second.setReply('getActiveTab', { ok: true, result: { id: 'tab-1' } });
    getChildWindowMock.mockReturnValue(second.window);
    const restarted = awaitBrowserCommandResult('host-restart', { type: 'getActiveTab' });
    await jest.advanceTimersByTimeAsync(5);
    await expect(restarted).resolves.toMatchObject({ ok: true });

    const after = getBrowserCommandMetrics();
    expect(after.since).toBe(before.since);
    expect(after.operations.command.count).toBe(before.operations.command.count + 1);
    expect(after.orphans).toMatchObject({ total: 0, pendingCommands: 0 });
  });

  it('20 次打开/关闭后孤儿与待回执归零', async () => {
    const page = makeScriptedWindow(5);
    page.setDelay(1);
    page.setReply('navigate', { ok: true });
    page.setReply('closeTab', { ok: true });
    getChildWindowMock.mockReturnValue(page.window);
    const before = getBrowserCommandMetrics();

    for (let index = 0; index < 20; index += 1) {
      const open = awaitBrowserCommandResult('host-cycle', { type: 'navigate' });
      await jest.advanceTimersByTimeAsync(1);
      await expect(open).resolves.toMatchObject({ ok: true });
      const close = awaitBrowserCommandResult('host-cycle', { type: 'closeTab' });
      await jest.advanceTimersByTimeAsync(1);
      await expect(close).resolves.toMatchObject({ ok: true });
    }

    const after = getBrowserCommandMetrics();
    expect(after.operations.open.count - before.operations.open.count).toBe(20);
    expect(after.operations.command.count - before.operations.command.count).toBe(20);
    expect(after.orphans).toEqual({
      total: 0,
      staleTargets: 0,
      unresponsiveTargets: 0,
      pendingCommands: 0,
      windowBindings: 0,
    });
  });
});
