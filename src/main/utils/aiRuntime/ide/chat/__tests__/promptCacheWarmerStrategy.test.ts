/**
 * promptCacheWarmer 策略接线测试 — warm_schedule/hit/miss/abort 观测 + A1 预热决策钩子
 */
import { PromptCacheWarmer } from '../promptCacheWarmer';
import {
  resetStrategyBusForTest,
  subscribeDecision,
  subscribeObserve,
} from '../../../core/strategy-events/strategyEventBus';
import {
  STRATEGY_DECISION_CACHE_WARMING,
  STRATEGY_OBSERVE_WARM_ABORT,
  STRATEGY_OBSERVE_WARM_HIT,
  STRATEGY_OBSERVE_WARM_MISS,
  STRATEGY_OBSERVE_WARM_SCHEDULE,
} from '../../../core/strategy-events/eventTypes';
import type { StrategyDecisionEvent, StrategyObserveEvent } from '../../../core/strategy-events/sharedEvents';
import type { CacheWarmReplayResult, PromptCacheWarmingMode } from '../cacheWarmerCore';
import type { WarmPhasePayload } from '../../../core/strategy-events/eventTypes';

/** 预热器假时钟测试环境（与 cacheWarmerCore.test 同构） */
function createWarmerHarness(
  replayResults: Array<CacheWarmReplayResult | null | 'throw'>,
  promptTokens: number,
  mode: PromptCacheWarmingMode = 'idle',
) {
  let currentTime = 0;
  let timerFn: (() => void) | null = null;
  let timerDueAt = 0;
  let replayIndex = 0;
  const warmer = new PromptCacheWarmer({
    getPromptTokens: () => promptTokens,
    getMode: () => mode,
    replay: async () => {
      const item = replayResults[Math.min(replayIndex, replayResults.length - 1)];
      replayIndex += 1;
      if (item === 'throw') {
        throw new Error('replay failed');
      }
      return item;
    },
    now: () => currentTime,
    setTimer: (fn, ms) => {
      timerFn = fn;
      timerDueAt = currentTime + ms;
      return 'timer';
    },
    clearTimer: () => {
      timerFn = null;
    },
  });
  return {
    warmer,
    advance(ms: number) {
      const target = currentTime + ms;
      while (currentTime < target) {
        if (timerFn && timerDueAt <= target) {
          currentTime = timerDueAt;
          const fn = timerFn;
          timerFn = null;
          fn();
        } else {
          currentTime = target;
        }
      }
    },
    async settle() {
      await Promise.resolve();
      await Promise.resolve();
    },
    get replayCount() {
      return replayIndex;
    },
  };
}

/** 收集观测事件 */
function collectObserve(type: string): { events: StrategyObserveEvent<string, unknown>[]; unsub: () => void } {
  const events: StrategyObserveEvent<string, unknown>[] = [];
  const unsub = subscribeObserve(type, (event) => {
    events.push(event);
  }, { source: 'test' });
  return { events, unsub };
}

beforeEach(() => {
  resetStrategyBusForTest();
});

describe('warm_* 观测发射', () => {
  it('调度成功 → warm_schedule；命中重放 → warm_hit', async () => {
    const HIT = { cachedTokens: 250_000, cachedWriteTokens: 0 };
    const schedule = collectObserve(STRATEGY_OBSERVE_WARM_SCHEDULE);
    const hit = collectObserve(STRATEGY_OBSERVE_WARM_HIT);
    const h = createWarmerHarness([HIT], 300_000);
    h.warmer.start('idle');
    expect(h.warmer.status.state).toBe('scheduled');
    schedule.unsub();
    expect(schedule.events).toHaveLength(1);
    expect(schedule.events[0]!.data).toEqual({
      phase: 'idle',
      promptTokens: 300_000,
      costUsd: 0,
      reason: 'scheduled',
    });
    h.advance(270_000);
    await h.settle();
    hit.unsub();
    expect(h.replayCount).toBe(1);
    expect(hit.events).toHaveLength(1);
    expect(hit.events[0]!.data).toMatchObject({ phase: 'idle', reason: 'refresh hit' });
  });

  it('未命中 → warm_miss + warm_abort（停止）', async () => {
    const MISS = { cachedTokens: 0, cachedWriteTokens: 250_000 };
    const miss = collectObserve(STRATEGY_OBSERVE_WARM_MISS);
    const abort = collectObserve(STRATEGY_OBSERVE_WARM_ABORT);
    const h = createWarmerHarness([MISS], 300_000);
    h.warmer.start('idle');
    h.advance(270_000);
    await h.settle();
    miss.unsub();
    abort.unsub();
    expect(miss.events).toHaveLength(1);
    expect(miss.events[0]!.data).toMatchObject({ reason: 'refresh missed the cache' });
    expect(abort.events).toHaveLength(1);
    expect(abort.events[0]!.data).toMatchObject({ reason: 'refresh missed the cache' });
    expect(h.warmer.status.state).toBe('inactive');
  });

  it('重放失败 → warm_abort（refresh failed）；cancel 例行轮换不打点', async () => {
    const abort = collectObserve(STRATEGY_OBSERVE_WARM_ABORT);
    // info 例行轮换（新轮 cancel 旧预热器）不产生 abort 事件
    const cancelled = createWarmerHarness([null], 300_000);
    cancelled.warmer.start('idle');
    cancelled.warmer.cancel();
    // info 重放失败路径：独立预热器走 null 重放结果
    const h = createWarmerHarness([null], 300_000);
    h.warmer.start('idle');
    h.advance(600_000);
    await h.settle();
    abort.unsub();
    const reasons = abort.events.map((e) => (e.data as WarmPhasePayload).reason);
    expect(reasons).toContain('refresh failed');
  });

  it('经济性闸未排程 → 不发 warm_schedule（调度未发生）', () => {
    const schedule = collectObserve(STRATEGY_OBSERVE_WARM_SCHEDULE);
    const h = createWarmerHarness([], 100_000);
    h.warmer.start('idle');
    schedule.unsub();
    expect(schedule.events).toHaveLength(0);
    expect(h.warmer.status.state).toBe('inactive');
  });
});

describe('A1 cache_warming_decision 决策钩子', () => {
  const HIT: CacheWarmReplayResult = { cachedTokens: 250_000, cachedWriteTokens: 0 };

  /** 宏任务排空：等待 start 的 A1 决策缓存回写 */
  async function drainMacrotask(): Promise<void> {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 0);
    });
  }

  it('无订阅者 → 默认决策（继续重放），行为与既有一致', async () => {
    const h = createWarmerHarness([HIT], 300_000);
    h.warmer.start('idle');
    await drainMacrotask();
    h.advance(270_000);
    await h.settle();
    expect(h.replayCount).toBe(1);
    expect(h.warmer.status.state).toBe('scheduled');
  });

  it('订阅者否决（shouldWarm=false）→ 本轮重放不发起并停止', async () => {
    const seen: StrategyDecisionEvent<string, unknown>[] = [];
    const unsub = subscribeDecision(STRATEGY_DECISION_CACHE_WARMING, (event) => {
      seen.push(event);
      return { mode: 'idle', shouldWarm: false, reason: 'vetoed' };
    }, { source: 'veto' });
    const h = createWarmerHarness([HIT], 300_000);
    h.warmer.start('idle');
    await drainMacrotask();
    h.advance(270_000);
    await h.settle();
    unsub();
    expect(seen).toHaveLength(1);
    // info 默认决策 data 携带当前模式与不干预语义
    expect(seen[0]!.data).toMatchObject({ mode: 'idle', shouldWarm: true });
    expect(h.replayCount).toBe(0);
    expect(h.warmer.status.state).toBe('inactive');
    expect(h.warmer.status.stopReason).toBe('stopped by strategy');
  });

  it('订阅者异常 → 总线降级为不干预，重放照常', async () => {
    const unsub = subscribeDecision(STRATEGY_DECISION_CACHE_WARMING, () => {
      throw new Error('subscriber boom');
    }, { source: 'boom' });
    const h = createWarmerHarness([HIT], 300_000);
    h.warmer.start('idle');
    await drainMacrotask();
    h.advance(270_000);
    await h.settle();
    unsub();
    expect(h.replayCount).toBe(1);
    expect(h.warmer.status.state).toBe('scheduled');
  });
});
