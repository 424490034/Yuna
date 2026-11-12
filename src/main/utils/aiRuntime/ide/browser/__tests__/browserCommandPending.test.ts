// info 浏览器命令待回执登记表测试：超时分类、窗口清理与错误结构

import {
  BrowserCommandPendingRegistry,
  createBrowserCommandError,
  createBrowserCommandSuccess,
  DEFAULT_BROWSER_COMMAND_TIMEOUT_MS,
  resolveBrowserCommandTimeout,
  type BrowserCommandResult,
} from '../browserCommandPending';

describe('browserCommandPending', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('默认超时为 20 秒，显式值优先', () => {
    expect(resolveBrowserCommandTimeout()).toBe(DEFAULT_BROWSER_COMMAND_TIMEOUT_MS);
    expect(resolveBrowserCommandTimeout(5_000)).toBe(5_000);
    expect(resolveBrowserCommandTimeout({ timeoutMs: 1_200 })).toBe(1_200);
    expect(resolveBrowserCommandTimeout({ timeoutMs: 0 })).toBe(
      DEFAULT_BROWSER_COMMAND_TIMEOUT_MS,
    );
  });

  it('错误结构固定并带分类', () => {
    expect(createBrowserCommandError('no-window')).toEqual({
      ok: false,
      error: 'browser-window-not-open',
      errorCode: 'no-window',
    });
    expect(createBrowserCommandError('rejected')).toEqual({
      ok: false,
      error: 'command-failed',
      errorCode: 'rejected',
    });
    expect(createBrowserCommandSuccess('done')).toEqual({ ok: true, result: 'done' });
  });

  it('超时后以 command-timeout 结算并释放登记', () => {
    const registry = new BrowserCommandPendingRegistry();
    const results: BrowserCommandResult[] = [];
    registry.register({
      hostKey: 'host-1',
      commandId: 'cmd-1',
      timeoutMs: 20_000,
      resolve: (result) => results.push(result),
    });

    jest.advanceTimersByTime(20_000);
    expect(results).toEqual([
      { ok: false, error: 'command-timeout', errorCode: 'command-timeout' },
    ]);
    expect(registry.size()).toBe(0);
    expect(registry.countHost('host-1')).toBe(0);
  });

  it('按窗口清理全部待回执命令', () => {
    const registry = new BrowserCommandPendingRegistry();
    const results = new Map<string, BrowserCommandResult>();
    for (const commandId of ['a', 'b']) {
      registry.register({
        hostKey: 'host-1',
        commandId,
        timeoutMs: 20_000,
        resolve: (result) => results.set(commandId, result),
      });
    }
    registry.register({
      hostKey: 'host-2',
      commandId: 'c',
      timeoutMs: 20_000,
      resolve: (result) => results.set('c', result),
    });

    expect(registry.rejectHost('host-1', createBrowserCommandError('window-destroyed'))).toBe(2);
    expect(results.get('a')?.errorCode).toBe('window-destroyed');
    expect(results.get('b')?.errorCode).toBe('window-destroyed');
    expect(results.has('c')).toBe(false);
    expect(registry.countHost('host-1')).toBe(0);
    expect(registry.countHost('host-2')).toBe(1);
  });

  it('回执结算后不再触发超时', () => {
    const registry = new BrowserCommandPendingRegistry();
    const results: BrowserCommandResult[] = [];
    registry.register({
      hostKey: 'host-1',
      commandId: 'cmd-1',
      timeoutMs: 20_000,
      resolve: (result) => results.push(result),
    });

    expect(registry.settle('cmd-1', createBrowserCommandSuccess('ok'))).toBe(true);
    jest.advanceTimersByTime(20_000);
    expect(results).toEqual([{ ok: true, result: 'ok' }]);
    expect(registry.settle('cmd-1', createBrowserCommandSuccess('again'))).toBe(false);
  });

  it('清理全部命令用于退出兜底', () => {
    const registry = new BrowserCommandPendingRegistry();
    const results: BrowserCommandResult[] = [];
    registry.register({
      hostKey: 'host-1',
      commandId: 'cmd-1',
      timeoutMs: 20_000,
      resolve: (result) => results.push(result),
    });
    expect(registry.clear()).toBe(1);
    expect(results[0]?.errorCode).toBe('window-destroyed');
    expect(registry.size()).toBe(0);
  });
});
