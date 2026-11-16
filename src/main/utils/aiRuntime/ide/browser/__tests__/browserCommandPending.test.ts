// info 浏览器命令待回执登记表测试：超时分类、窗口清理与错误结构

import {
  BrowserCommandPendingRegistry,
  createBrowserCommandError,
  createBrowserCommandSuccess,
  DEFAULT_BROWSER_COMMAND_TIMEOUT_MS,
  resolveBrowserCommandDeadline,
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

  it('共享截止时间收紧各命令等待时长，预算不会各自重新起算', () => {
    const registry = new BrowserCommandPendingRegistry();
    const results = new Map<string, BrowserCommandResult>();
    const deadlineAt = Date.now() + 1_000;
    registry.register({
      hostKey: 'host-1',
      commandId: 'a',
      timeoutMs: 20_000,
      deadlineAt,
      resolve: (result) => results.set('a', result),
    });
    jest.advanceTimersByTime(400);
    registry.register({
      hostKey: 'host-1',
      commandId: 'b',
      timeoutMs: 20_000,
      deadlineAt,
      resolve: (result) => results.set('b', result),
    });
    expect(results.size).toBe(0);
    jest.advanceTimersByTime(600);
    expect(results.get('a')?.errorCode).toBe('command-timeout');
    expect(results.get('b')?.errorCode).toBe('command-timeout');
    expect(registry.size()).toBe(0);
  });

  it('快速读超时返回 unresponsive 分类与恢复指引', () => {
    const registry = new BrowserCommandPendingRegistry();
    const results: BrowserCommandResult[] = [];
    registry.register({
      hostKey: 'host-1',
      commandId: 'read-1',
      timeoutMs: 3_000,
      quickRead: true,
      resolve: (result) => results.push(result),
    });
    jest.advanceTimersByTime(3_000);
    expect(results[0]?.errorCode).toBe('unresponsive');
    expect(results[0]?.error).toContain('reload');
    expect(results[0]?.error).toContain('navigate');
    expect(registry.size()).toBe(0);
  });

  it('截止时间入参可被解析并收紧超时', () => {
    const deadlineAt = Date.now() + 1_500;
    expect(resolveBrowserCommandDeadline({ deadlineAt })).toBe(deadlineAt);
    expect(resolveBrowserCommandTimeout({ timeoutMs: 20_000, deadlineAt })).toBe(1_500);
  });

  it('取消后不残留待回执与计时器', () => {
    const registry = new BrowserCommandPendingRegistry();
    registry.register({
      hostKey: 'host-1',
      commandId: 'read-1',
      timeoutMs: 3_000,
      quickRead: true,
      resolve: () => undefined,
    });
    expect(registry.has('read-1')).toBe(true);
    registry.clear(createBrowserCommandError('window-destroyed'));
    expect(registry.has('read-1')).toBe(false);
    jest.advanceTimersByTime(3_000);
    expect(registry.size()).toBe(0);
  });

  it('同一目标只允许一条在途命令，busy 时返回占用者', () => {
    const registry = new BrowserCommandPendingRegistry();
    const first = registry.tryRegister({
      hostKey: 'host-1',
      commandId: 'cmd-1',
      timeoutMs: 20_000,
      targetKey: 'host-1\u0000tab-1',
      tabId: 'tab-1',
      commandType: 'readPage',
      ownerId: 'agent:parent',
      resolve: () => undefined,
    });
    expect(first.ok).toBe(true);

    const second = registry.tryRegister({
      hostKey: 'host-1',
      commandId: 'cmd-2',
      timeoutMs: 20_000,
      targetKey: 'host-1\u0000tab-1',
      tabId: 'tab-1',
      commandType: 'clickElement',
      ownerId: 'agent:sub',
      resolve: () => undefined,
    });
    expect(second).toMatchObject({
      ok: false,
      reason: 'busy',
      occupant: {
        commandId: 'cmd-1',
        commandType: 'readPage',
        ownerId: 'agent:parent',
      },
    });
    expect(registry.countTargets()).toBe(1);

    registry.settle('cmd-1', createBrowserCommandSuccess());
    expect(registry.countTargets()).toBe(0);
    expect(registry.getTargetOccupant('host-1\u0000tab-1')).toBeUndefined();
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
