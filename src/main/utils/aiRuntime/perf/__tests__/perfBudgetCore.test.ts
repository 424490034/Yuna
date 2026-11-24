/**
 * 性能预算核心测试：计时、最优取样、预算判定、规模退化与豁免开关
 */

import {
  PERF_GATE_SKIP_ENV,
  assertPerfBudget,
  assertPerfScaling,
  bestPerfAsync,
  bestPerfSync,
  evaluatePerfBudget,
  evaluatePerfScaling,
  isPerfGateSkipped,
  measurePerfAsync,
  measurePerfSync,
} from '../perfBudgetCore';

describe('perfBudgetCore', () => {
  afterEach(() => {
    delete process.env[PERF_GATE_SKIP_ENV];
  });

  it('计时同步与异步任务并返回结果', async () => {
    const sync = measurePerfSync(() => 21 + 21);
    expect(sync.result).toBe(42);
    expect(sync.durationMs).toBeGreaterThanOrEqual(0);

    const asyncSample = await measurePerfAsync(async () => 'ok');
    expect(asyncSample.result).toBe('ok');
    expect(asyncSample.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('同步多次取样执行全部次数', () => {
    let index = 0;
    const best = bestPerfSync(() => index++, 3);
    expect(best.result).toBeGreaterThanOrEqual(0);
    expect(best.durationMs).toBeGreaterThanOrEqual(0);
    expect(index).toBe(3);
  });

  it('异步多次取样返回耗时最优值', async () => {
    // info 取样间隔拉开梯度，避免测试框架追踪定时器时把最短样本抬高到相邻样本
    const delays = [20, 240, 120];
    let index = 0;
    const best = await bestPerfAsync(async () => {
      const delay = delays[index];
      index += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
      return delay;
    }, delays.length);
    expect(best.result).toBe(20);
    expect(index).toBe(delays.length);
  });

  it('预算内通过，超预算失败并抛出诊断错误', () => {
    const within = evaluatePerfBudget({ label: '内建派发', durationMs: 12, budgetMs: 50 });
    expect(within.ok).toBe(true);
    expect(within.message).toContain('内建派发');
    expect(() => assertPerfBudget(within)).not.toThrow();

    const over = evaluatePerfBudget({ label: '会话索引', durationMs: 80, budgetMs: 50 });
    expect(over.ok).toBe(false);
    expect(() => assertPerfBudget(over)).toThrow(/性能预算超限/);
  });

  it('显式豁免开关跳过阈值断言', () => {
    process.env[PERF_GATE_SKIP_ENV] = '1';
    expect(isPerfGateSkipped()).toBe(true);
    const over = evaluatePerfBudget({ label: '索引查询', durationMs: 500, budgetMs: 1 });
    expect(over.skipped).toBe(true);
    expect(over.ok).toBe(true);
    expect(() => assertPerfBudget(over)).not.toThrow();
  });

  it('规模退化按单位成本放大倍数拦截', () => {
    const linear = evaluatePerfScaling({
      label: '线性规模',
      smallDurationMs: 10,
      smallUnits: 1_000,
      largeDurationMs: 100,
      largeUnits: 10_000,
      maxPerUnitRatio: 2,
    });
    expect(linear.ok).toBe(true);

    const degraded = evaluatePerfScaling({
      label: '超线性规模',
      smallDurationMs: 10,
      smallUnits: 1_000,
      largeDurationMs: 2_000,
      largeUnits: 10_000,
      maxPerUnitRatio: 2,
    });
    expect(degraded.ok).toBe(false);
    expect(() => assertPerfScaling(degraded)).toThrow(/规模退化超限/);
  });
});
