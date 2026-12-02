// info 等待窗口计划测试：单目标顶层、多目标阶梯、配置上限与显式缩短

import {
  formatWaitElapsedReport,
  resolveWaitWindowPlan,
  runWaitKernel,
  WAIT_LADDER_MS,
  WAIT_MAX_LIMIT_MS,
  WAIT_TOP_RUNG,
} from '../waitKernelCore';

describe('resolveWaitWindowPlan 单目标', () => {
  it('首个单目标等待直接取最大窗口，不再逐级阶梯', () => {
    expect(resolveWaitWindowPlan({ rung: 0, targetCount: 1 })).toEqual({
      rung: WAIT_TOP_RUNG,
      windowMs: WAIT_MAX_LIMIT_MS,
      nextWindowMs: WAIT_MAX_LIMIT_MS,
    });
    expect(WAIT_MAX_LIMIT_MS).toBe(240_000);
    expect(WAIT_MAX_LIMIT_MS).toBeLessThanOrEqual(5 * 60_000);
  });

  it('显式 timeout 只缩短本次窗口，下一次仍按最大窗口提示', () => {
    const plan = resolveWaitWindowPlan({ requestedMs: 10_000, rung: 0, targetCount: 1 });
    expect(plan.windowMs).toBe(10_000);
    expect(plan.nextWindowMs).toBe(WAIT_MAX_LIMIT_MS);
  });

  it('显式 timeout 超过最大窗口时仍按最大窗口封顶', () => {
    const plan = resolveWaitWindowPlan({ requestedMs: 10 * 60_000, rung: 0, targetCount: 1 });
    expect(plan.windowMs).toBe(WAIT_MAX_LIMIT_MS);
  });

  it('配置上限参与取最小值，并同步下一次窗口提示', () => {
    expect(
      resolveWaitWindowPlan({ rung: 0, targetCount: 1, configuredMs: 60_000 }),
    ).toEqual({ rung: WAIT_TOP_RUNG, windowMs: 60_000, nextWindowMs: 60_000 });
    expect(
      resolveWaitWindowPlan({ rung: 0, targetCount: 1, configuredMs: 10 * 60_000 }),
    ).toMatchObject({ windowMs: WAIT_MAX_LIMIT_MS, nextWindowMs: WAIT_MAX_LIMIT_MS });
  });
});

describe('resolveWaitWindowPlan 多目标', () => {
  it('多目标保持逐级阶梯', () => {
    expect(resolveWaitWindowPlan({ rung: 0, targetCount: 2 })).toEqual({
      rung: 0,
      windowMs: WAIT_LADDER_MS[0],
      nextWindowMs: WAIT_LADDER_MS[1],
    });
    expect(resolveWaitWindowPlan({ rung: 3, targetCount: 2 })).toEqual({
      rung: WAIT_TOP_RUNG,
      windowMs: 240_000,
      nextWindowMs: 240_000,
    });
  });

  it('多目标配置上限压过阶梯并同步下一次窗口', () => {
    expect(
      resolveWaitWindowPlan({ rung: 0, targetCount: 3, configuredMs: 3_000 }),
    ).toEqual({ rung: 0, windowMs: 3_000, nextWindowMs: 3_000 });
  });

  it('配置为 0、负数或非法值时不设上限', () => {
    const base = resolveWaitWindowPlan({ rung: 1, targetCount: 2 });
    expect(resolveWaitWindowPlan({ rung: 1, targetCount: 2, configuredMs: 0 })).toEqual(base);
    expect(resolveWaitWindowPlan({ rung: 1, targetCount: 2, configuredMs: -1 })).toEqual(base);
    expect(
      resolveWaitWindowPlan({ rung: 1, targetCount: 2, configuredMs: Number.NaN }),
    ).toEqual(base);
  });

  it('显式 timeout 为 0 或 NaN 时不参与缩短', () => {
    const base = resolveWaitWindowPlan({ rung: 0, targetCount: 2 });
    expect(resolveWaitWindowPlan({ requestedMs: 0, rung: 0, targetCount: 2 })).toEqual(base);
    expect(
      resolveWaitWindowPlan({ requestedMs: Number.NaN, rung: 0, targetCount: 2 }),
    ).toEqual(base);
  });
});

describe('等待窗口文案一致性', () => {
  it('单目标超时文案按实际下一次最大窗口提示', () => {
    const plan = resolveWaitWindowPlan({ rung: 0, targetCount: 1 });
    const text = formatWaitElapsedReport({
      subject: 'the background job',
      waitedMs: plan.windowMs,
      rung: plan.rung,
      nextWindowMs: plan.nextWindowMs,
    });
    expect(text).toContain('after 4m');
    expect(text).toContain('up to 4m');
    expect(text).not.toContain('10.0s');
  });

  it('配置缩短后文案不谎报阶梯下一窗口', () => {
    const plan = resolveWaitWindowPlan({ rung: 2, targetCount: 2, configuredMs: 15_000 });
    const text = formatWaitElapsedReport({
      subject: 'the persistent service',
      waitedMs: plan.windowMs,
      rung: plan.rung,
      nextWindowMs: plan.nextWindowMs,
    });
    expect(text).toContain('after 15.0s');
    expect(text).toContain('up to 15.0s');
    expect(text).not.toContain('up to 10.0s');
    expect(text).not.toContain('up to 30.0s');
  });

  it('等待内核超时结果使用传入的下一次窗口', async () => {
    const plan = resolveWaitWindowPlan({ rung: 0, targetCount: 1 });
    const result = await runWaitKernel({
      limitMs: 20,
      rung: plan.rung,
      nextWindowMs: plan.nextWindowMs,
      isReady: () => false,
      pollIntervalMs: 5,
    });
    expect(result.outcome).toBe('timeout');
    expect(result.text).toContain('up to 4m');
  });
});
