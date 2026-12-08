/** waitKernelLadder 单测：阶梯窗口、缓存寿命余量与显式/配置上限。 */
import {
  WAIT_LADDER_MS,
  WAIT_MAX_LIMIT_MS,
  WAIT_TOP_MAX_MS,
  resolveAgentWaitTopMs,
  resolveWaitWindowPlan,
} from '../waitKernelLadder';

describe('waitKernelLadder', () => {
  it('阶梯为 5 秒与 240 秒两档，顶层基础窗口为 4 分钟', () => {
    expect([...WAIT_LADDER_MS]).toEqual([5_000, 240_000]);
    expect(WAIT_MAX_LIMIT_MS).toBe(240_000);
    expect(WAIT_TOP_MAX_MS).toBe(1_800_000);
  });

  it('5 分钟缓存寿命下顶层取 240 秒（寿命减 60 秒）', () => {
    expect(resolveAgentWaitTopMs(300_000)).toBe(240_000);
  });

  it('长缓存寿命下顶层放宽到 30 分钟绝对上限', () => {
    expect(resolveAgentWaitTopMs(3_600_000)).toBe(1_800_000);
    expect(resolveAgentWaitTopMs(7_200_000)).toBe(1_800_000);
  });

  it('中等缓存寿命下顶层取寿命减余量', () => {
    expect(resolveAgentWaitTopMs(600_000)).toBe(540_000);
  });

  it('未知缓存寿命时顶层取 4 分钟基础窗口', () => {
    expect(resolveAgentWaitTopMs(undefined)).toBe(240_000);
    expect(resolveAgentWaitTopMs(Number.NaN)).toBe(240_000);
  });

  it('单目标直接取缓存派生的顶层窗口', () => {
    const plan = resolveWaitWindowPlan({
      targetCount: 1,
      rung: 0,
      cacheTtlMs: 3_600_000,
    });
    expect(plan.windowMs).toBe(1_800_000);
    expect(plan.rung).toBe(1);
  });

  it('已知极短缓存寿命时顶层不低于 240 秒下限', () => {
    expect(resolveAgentWaitTopMs(30_000)).toBe(240_000);
  });

  it('显式 timeout 与配置上限缩短当前窗口，不抬高下一次窗口', () => {
    const plan = resolveWaitWindowPlan({
      targetCount: 1,
      rung: 0,
      requestedMs: 30_000,
      configuredMs: 120_000,
      cacheTtlMs: 300_000,
    });
    expect(plan.windowMs).toBe(30_000);
    // 下一次窗口只受配置上限约束
    expect(plan.nextWindowMs).toBe(120_000);
  });

  it('多目标按阶梯；顶层用缓存派生的上限', () => {
    const first = resolveWaitWindowPlan({ targetCount: 2, rung: 0, cacheTtlMs: 300_000 });
    expect(first.windowMs).toBe(5_000);
    const top = resolveWaitWindowPlan({ targetCount: 2, rung: 1, cacheTtlMs: 300_000 });
    expect(top.windowMs).toBe(240_000);
  });
});
