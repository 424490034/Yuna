/**
 * rendererCrashRecovery 单测 — 渲染进程崩溃处理核心：
 * 首次崩溃自动重载并提示、时间窗内反复崩溃改弹窗（重新加载 / 关闭）、
 * clean-exit 与退出流程不重载、结构化日志含窗口身份与最近内存样本、时间窗过期计数复位。
 */

jest.mock('electron', () => ({
  app: { on: jest.fn() },
  BrowserWindow: { getAllWindows: jest.fn(() => []), fromWebContents: jest.fn(() => null) },
  dialog: { showMessageBox: jest.fn() },
}));
jest.mock('../../../logger', () => ({ errorLogger: { error: jest.fn() } }));
jest.mock('../yunaAppWindow', () => ({
  getYunaWindowIdByWebContentsId: jest.fn(() => null),
  getYunaWindowSurfaceById: jest.fn(() => null),
}));
jest.mock('../yunaQuitState', () => ({ isYunaQuitInProgress: jest.fn(() => false) }));
jest.mock('../../../aiRuntime/perf/rendererMemoryTelemetry', () => ({
  readRecentRendererMemory: jest.fn(() => []),
}));

import {
  CRASH_AUTO_RELOAD_DELAY_MS,
  CRASH_ATTEMPT_WINDOW_MS,
  CRASH_MAX_AUTO_RELOADS,
  createRendererCrashRecovery,
  crashReasonLabel,
  type RendererCrashRecoveryDeps,
  type RendererCrashTarget,
} from '../rendererCrashRecovery';

/** 构造一份崩溃目标 */
function makeTarget(over: Partial<RendererCrashTarget> = {}): RendererCrashTarget {
  return {
    winId: 'win-agent',
    surface: 'agent',
    webContentsId: 101,
    reason: 'oom',
    exitCode: -536870904,
    url: 'http://127.0.0.1/packages/ide/ide.html?yunaWinId=win-agent',
    windowTitle: 'coding agent',
    ...over,
  };
}

/** 最近内存样本桩 */
const memorySample = {
  winId: 'win-agent',
  surface: 'agent',
  sequence: 9,
  sampledAt: 1_700_000_000_000,
  heapUsedBytes: 300 * 1024 * 1024,
  heapTotalBytes: 400 * 1024 * 1024,
  heapLimitBytes: 8192 * 1024 * 1024,
  domNodes: 5000,
  documents: 2,
  visibility: 'visible',
  uptimeMs: 100_000,
};

/** 创建可控依赖的恢复控制器 */
function makeRecovery(over: Partial<RendererCrashRecoveryDeps> = {}) {
  /** 可调时钟 */
  const clock = { now: 1_700_000_000_000 };
  /** 已排期的延迟调用 */
  const scheduled: Array<{ fn: () => void; delay: number }> = [];
  const deps = {
    now: () => clock.now,
    reload: jest.fn(),
    closeWindow: jest.fn(),
    showMessageBox: jest.fn(async () => 0),
    log: jest.fn(),
    readRecentMemory: jest.fn(() => [memorySample]),
    isQuitting: () => false,
    schedule: jest.fn((fn: () => void, delay: number) => {
      scheduled.push({ fn, delay });
    }),
    ...over,
  };
  const recovery = createRendererCrashRecovery(deps);
  return { recovery, deps, clock, scheduled };
}

/** 冲刷微任务 */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('rendererCrashRecovery 核心', () => {
  it('首次崩溃：自动重载（延迟）+ 信息提示 + 结构化日志（窗口身份/原因/内存样本）', async () => {
    const { recovery, deps, scheduled } = makeRecovery();
    const target = makeTarget();
    const result = recovery.handleCrash(target);
    expect(result).toEqual({ action: 'auto-reload', attempts: 1 });
    expect(deps.schedule).toHaveBeenCalledTimes(1);
    expect(scheduled[0].delay).toBe(CRASH_AUTO_RELOAD_DELAY_MS);
    scheduled[0].fn();
    expect(deps.reload).toHaveBeenCalledWith(target);
    await flushMicrotasks();
    expect(deps.showMessageBox).toHaveBeenCalledTimes(1);
    const [, options] = (deps.showMessageBox as jest.Mock).mock.calls[0];
    expect(options.buttons).toEqual(['知道了']);
    expect(options.message).toContain('Agent 窗口');
    expect(options.detail).toContain('内存不足');
    const logLine = (deps.log as jest.Mock).mock.calls[0][0] as string;
    expect(logLine).toContain('[RENDERER_CRASH]');
    expect(logLine).toContain('action=auto-reload');
    expect(logLine).toContain('win=win-agent');
    expect(logLine).toContain('surface=agent');
    expect(logLine).toContain('reason=oom');
    expect(logLine).toContain('recentMemory=');
    expect(logLine).toContain('300');
  });

  it('时间窗内反复崩溃：第 N+1 次改为弹窗（重新加载 / 关闭），不再自动重载', async () => {
    const { recovery, deps, scheduled } = makeRecovery();
    const target = makeTarget();
    for (let i = 1; i <= CRASH_MAX_AUTO_RELOADS; i += 1) {
      expect(recovery.handleCrash(target).action).toBe('auto-reload');
    }
    expect(scheduled).toHaveLength(CRASH_MAX_AUTO_RELOADS);
    const third = recovery.handleCrash(target);
    expect(third).toEqual({ action: 'prompt', attempts: CRASH_MAX_AUTO_RELOADS + 1 });
    expect(scheduled).toHaveLength(CRASH_MAX_AUTO_RELOADS);
    await flushMicrotasks();
    expect(deps.showMessageBox).toHaveBeenCalledTimes(CRASH_MAX_AUTO_RELOADS + 1);
    const [, options] = (deps.showMessageBox as jest.Mock).mock.calls.at(-1)!;
    expect(options.buttons).toEqual(['重新加载窗口', '关闭窗口']);
    expect(options.title).toBe('窗口渲染进程反复崩溃');
    // info 默认响应 0（重新加载）：重置计数并直接重载
    expect(deps.reload).toHaveBeenCalledWith(target);
    expect(recovery.handleCrash(target).action).toBe('auto-reload');
  });

  it('反复崩溃弹窗选「关闭窗口」→ 关闭窗口不重载', async () => {
    const { recovery, deps } = makeRecovery({ showMessageBox: jest.fn(async () => 1) });
    const target = makeTarget();
    for (let i = 1; i <= CRASH_MAX_AUTO_RELOADS; i += 1) {
      recovery.handleCrash(target);
    }
    (deps.reload as jest.Mock).mockClear();
    recovery.handleCrash(target);
    await flushMicrotasks();
    expect(deps.closeWindow).toHaveBeenCalledWith(target);
    expect(deps.reload).not.toHaveBeenCalled();
  });

  it('clean-exit 与退出中：action=none，不重载不弹窗', () => {
    const clean = makeRecovery();
    expect(clean.recovery.handleCrash(makeTarget({ reason: 'clean-exit' }))).toEqual({
      action: 'none',
      attempts: 0,
    });
    expect(clean.deps.reload).not.toHaveBeenCalled();
    expect(clean.deps.showMessageBox).not.toHaveBeenCalled();
    expect(clean.deps.log).toHaveBeenCalledWith(expect.stringContaining('action=skip'));

    const quitting = makeRecovery({ isQuitting: () => true });
    expect(quitting.recovery.handleCrash(makeTarget())).toEqual({ action: 'none', attempts: 0 });
    expect(quitting.deps.reload).not.toHaveBeenCalled();
  });

  it('超出时间窗的崩溃计数过期：重新从 1 计并恢复自动重载', () => {
    const { recovery, deps, clock } = makeRecovery();
    const target = makeTarget();
    recovery.handleCrash(target);
    recovery.handleCrash(target);
    clock.now += CRASH_ATTEMPT_WINDOW_MS + 1;
    expect(recovery.handleCrash(target)).toEqual({ action: 'auto-reload', attempts: 1 });
    expect(deps.closeWindow).not.toHaveBeenCalled();
  });

  it('reset 清空计数', () => {
    const { recovery } = makeRecovery();
    const target = makeTarget();
    recovery.handleCrash(target);
    recovery.reset(target.winId);
    expect(recovery.handleCrash(target)).toEqual({ action: 'auto-reload', attempts: 1 });
  });

  it('crashReasonLabel 映射典型原因', () => {
    expect(crashReasonLabel('oom')).toContain('内存不足');
    expect(crashReasonLabel('crashed')).toContain('崩溃');
    expect(crashReasonLabel('weird')).toBe('weird');
  });
});
