/**
 * cacheWarmerCore 测试 — 假时钟驱动验证延迟计算、经济性决策与预热器双相位生命周期
 */
import {
  getCacheWarmingDelayMs,
  evaluateCacheWarmingDecision,
  parseCacheWarmingMode,
  IDLE_CONTINUATION_PROBABILITY,
  MAX_IDLE_WARMING_AGE_MS,
  MAX_WARMING_AGE_MS,
  MIN_EXPECTED_SAVINGS_TOKEN_UNITS,
  STREAMING_CONTINUATION_PROBABILITY,
  type CacheWarmReplayResult,
  type PromptCacheWarmingMode,
} from '../cacheWarmerCore';
import { PromptCacheWarmer } from '../promptCacheWarmer';

/** 预热器假时钟测试环境（mode 缺省 idle） */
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
    /** 等待重放 promise 微任务排空 */
    async settle() {
      await Promise.resolve();
      await Promise.resolve();
    },
    get replayCount() {
      return replayIndex;
    },
  };
}

describe('getCacheWarmingDelayMs', () => {
  it('5 分钟 TTL → 270 秒（90% 且留 10s 余量）', () => {
    expect(getCacheWarmingDelayMs(5 * 60_000)).toBe(270_000);
  });

  it('TTL ≤ 10 秒 → undefined（无法安全安排）', () => {
    expect(getCacheWarmingDelayMs(10_000)).toBeUndefined();
    expect(getCacheWarmingDelayMs(5_000)).toBeUndefined();
  });

  it('TTL 略超 10 秒 → 余量分支生效', () => {
    expect(getCacheWarmingDelayMs(10_500)).toBe(500);
  });
});

describe('evaluateCacheWarmingDecision', () => {
  it('前缀体积为 0 → 经济性不可判定，stop', () => {
    const d = evaluateCacheWarmingDecision(0);
    expect(d.economicsAvailable).toBe(false);
    expect(d.action).toBe('stop');
  });

  it('大前缀空闲期（续接概率 0.15）达到节省下限 → warm', () => {
    // info 0.15 × 1.15P − 0.1P ≥ 16k → P ≥ ~221k：取 300k 验证
    const d = evaluateCacheWarmingDecision(300_000);
    expect(d.action).toBe('warm');
    expect(d.economicsAvailable).toBe(true);
  });

  it('小前缀空闲期未达节省下限 → stop', () => {
    const d = evaluateCacheWarmingDecision(100_000);
    expect(d.action).toBe('stop');
  });

  it('流式期（续接概率 1）中等前缀即可达标', () => {
    const d = evaluateCacheWarmingDecision(50_000, { continuationProbability: 1 });
    expect(d.action).toBe('warm');
  });

  it('节省下限常量对齐基准（16k token 单位）', () => {
    expect(MIN_EXPECTED_SAVINGS_TOKEN_UNITS).toBe(16_000);
    expect(MAX_IDLE_WARMING_AGE_MS).toBe(30 * 60_000);
  });

  it('运行时内核参数校准（W6 核对记录）', () => {
    // info 双相位窗口：活跃轮期 60min / 空闲期 30min
    expect(MAX_WARMING_AGE_MS).toBe(60 * 60_000);
    expect(MAX_IDLE_WARMING_AGE_MS).toBe(30 * 60_000);
    // info 续接概率：空闲期经验常数 0.15；活跃轮期下一步请求必然到来（恒 1）
    expect(IDLE_CONTINUATION_PROBABILITY).toBe(0.15);
    expect(STREAMING_CONTINUATION_PROBABILITY).toBe(1);
    // info 延迟公式：90% TTL 且至少保留 10 秒余量；TTL ≤ 10s 返回 undefined
    expect(getCacheWarmingDelayMs(300_000)).toBe(270_000);
    expect(getCacheWarmingDelayMs(9_999)).toBeUndefined();
  });
});

describe('PromptCacheWarmer', () => {
  const HIT: CacheWarmReplayResult = { cachedTokens: 250_000, cachedWriteTokens: 0 };
  const MISS: CacheWarmReplayResult = { cachedTokens: 0, cachedWriteTokens: 250_000 };

  it('经济性达标 → scheduled，命中重放后续期重排', async () => {
    const h = createWarmerHarness([HIT, HIT], 300_000);
    h.warmer.start('idle');
    expect(h.warmer.status.state).toBe('scheduled');
    expect(h.warmer.status.nextWarmAt).toBe(270_000);
    h.advance(270_000);
    await h.settle();
    expect(h.replayCount).toBe(1);
    // info 命中后重排下一个 270s 周期
    expect(h.warmer.status.state).toBe('scheduled');
    expect(h.warmer.status.nextWarmAt).toBe(540_000);
  });

  it('未命中（带写入）→ 停止且不再重放', async () => {
    const h = createWarmerHarness([MISS], 300_000);
    h.warmer.start('idle');
    h.advance(270_000);
    await h.settle();
    expect(h.warmer.status.state).toBe('inactive');
    expect(h.warmer.status.stopReason).toBe('refresh missed the cache');
    h.advance(600_000);
    expect(h.replayCount).toBe(1);
  });

  it('重放抛错 → 停止（refresh failed）', async () => {
    const h = createWarmerHarness(['throw'], 300_000);
    h.warmer.start('idle');
    h.advance(270_000);
    await h.settle();
    expect(h.warmer.status.state).toBe('inactive');
    expect(h.warmer.status.stopReason).toBe('refresh failed');
  });

  it('重放返回 null（失败）→ 停止', async () => {
    const h = createWarmerHarness([null], 300_000);
    h.warmer.start('idle');
    h.advance(270_000);
    await h.settle();
    expect(h.warmer.status.stopReason).toBe('refresh failed');
  });

  it('小前缀经济性不达标 → 不安排任何重放', async () => {
    const h = createWarmerHarness([HIT], 100_000);
    h.warmer.start('idle');
    expect(h.warmer.status.state).toBe('inactive');
    expect(h.warmer.status.stopReason).toBe('expected savings below threshold');
    h.advance(600_000);
    expect(h.replayCount).toBe(0);
  });

  it('超过 30 分钟空闲安全窗口 → 停止', async () => {
    // info 1800s 窗口 ÷ 270s 周期：第 6 轮重排 nextWarmAt=1890s 已超窗，第 6 次 settle 后即停
    const h = createWarmerHarness(
      Array(8).fill(HIT) as CacheWarmReplayResult[],
      300_000,
    );
    h.warmer.start('idle');
    for (let i = 0; i < 6; i += 1) {
      h.advance(270_000);
      await h.settle();
    }
    expect(h.warmer.status.state).toBe('inactive');
    expect(h.warmer.status.stopReason).toBe('30-minute idle safety limit reached');
    expect(h.replayCount).toBe(6);
  });

  it('重放在途时 cancel → 结果被丢弃且状态保持取消', async () => {
    let releaseReplay!: (r: CacheWarmReplayResult) => void;
    let currentTime = 0;
    let timerFn: (() => void) | null = null;
    let timerDueAt = 0;
    const warmer = new PromptCacheWarmer({
      getPromptTokens: () => 300_000,
      replay: () =>
        new Promise<CacheWarmReplayResult>((resolve) => {
          releaseReplay = resolve;
        }),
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
    warmer.start('idle');
    currentTime = 270_000;
    // info 触发挂起定时器（闭包读取规避 TS 对捕获 let 的 CFA 窄化误判）
    const firePendingTimer = (): void => {
      if (timerFn) {
        const fn = timerFn;
        timerFn = null;
        fn();
      }
    };
    firePendingTimer();
    // info 重放在途（promise 未决）时取消
    warmer.cancel();
    expect(warmer.status.state).toBe('inactive');
    releaseReplay(HIT);
    await new Promise((r) => setTimeout(r, 0));
    // info 取消后结果不推进状态
    expect(warmer.status.state).toBe('inactive');
    expect(warmer.status.stopReason).toBe('cancelled');
    expect(timerDueAt).toBeGreaterThan(0);
  });

  it('重复 start 清理上一轮调度（替换语义）', async () => {
    const h = createWarmerHarness([HIT], 300_000);
    h.warmer.start('idle');
    h.warmer.start('idle');
    h.advance(270_000);
    await h.settle();
    // info 只有一次重放（首 start 的定时器已被二次 start 清除）
    expect(h.replayCount).toBe(1);
  });
});


describe('parseCacheWarmingMode', () => {
  it('合法值原样返回，非法/缺失回退 idle', () => {
    expect(parseCacheWarmingMode('off')).toBe('off');
    expect(parseCacheWarmingMode('streaming')).toBe('streaming');
    expect(parseCacheWarmingMode('idle')).toBe('idle');
    expect(parseCacheWarmingMode('bogus')).toBe('idle');
    expect(parseCacheWarmingMode(undefined)).toBe('idle');
    expect(parseCacheWarmingMode(42)).toBe('idle');
  });
});

describe('缓存预热双相位（设置域 cacheWarmingMode 三态）', () => {
  const HIT: CacheWarmReplayResult = { cachedTokens: 250_000, cachedWriteTokens: 0 };

  it('经济性决策按相位取概率：streaming 缺省概率 1，idle 缺省 0.15', () => {
    const streaming = evaluateCacheWarmingDecision(50_000, { phase: 'streaming' });
    expect(streaming.continuationProbability).toBe(1);
    expect(streaming.phase).toBe('streaming');
    expect(streaming.action).toBe('warm');
    const idle = evaluateCacheWarmingDecision(50_000, { phase: 'idle' });
    expect(idle.continuationProbability).toBeCloseTo(0.15);
    expect(idle.action).toBe('stop');
  });

  it('streaming 启动：状态相位 streaming，settle 后按 mode 分流', async () => {
    // info mode=streaming：轮结束即停（仅保护活跃轮期）
    const streamingMode = createWarmerHarness([HIT], 300_000, 'streaming');
    streamingMode.warmer.start('streaming');
    expect(streamingMode.warmer.status.state).toBe('scheduled');
    expect(streamingMode.warmer.status.phase).toBe('streaming');
    streamingMode.warmer.settle();
    expect(streamingMode.warmer.status.state).toBe('inactive');
    expect(streamingMode.warmer.status.stopReason).toBe('agent run settled');

    // info mode=idle：轮结束转空闲相位，定时器保留继续续热
    const idleMode = createWarmerHarness([HIT], 300_000, 'idle');
    idleMode.warmer.start('streaming');
    idleMode.warmer.settle();
    expect(idleMode.warmer.status.state).toBe('scheduled');
    expect(idleMode.warmer.status.phase).toBe('idle');
    idleMode.advance(270_000);
    await idleMode.settle();
    expect(idleMode.replayCount).toBe(1);
    expect(idleMode.warmer.status.state).toBe('scheduled');
  });

  it('mode=off：启动即停且不安排重放', () => {
    const h = createWarmerHarness([HIT], 300_000, 'off');
    h.warmer.start('streaming');
    expect(h.warmer.status.state).toBe('inactive');
    expect(h.warmer.status.stopReason).toBe('cache warming disabled');
    h.advance(600_000);
    expect(h.replayCount).toBe(0);
  });

  it('streaming 相位 60 分钟安全窗：超窗停止', async () => {
    // info 3600s 窗口 ÷ 270s 周期：第 14 轮重排 nextWarmAt=3780s 已超窗
    const h = createWarmerHarness(
      Array(20).fill(HIT) as CacheWarmReplayResult[],
      300_000,
      'streaming',
    );
    h.warmer.start('streaming');
    for (let i = 0; i < 14; i += 1) {
      h.advance(270_000);
      await h.settle();
    }
    expect(h.warmer.status.state).toBe('inactive');
    expect(h.warmer.status.stopReason).toBe('one-hour safety limit reached');
    expect(MAX_WARMING_AGE_MS).toBe(60 * 60_000);
  });
});

describe('缓存条目 TTL 跟随设置（短/长档排程）', () => {
  const HIT: CacheWarmReplayResult = { cachedTokens: 250_000, cachedWriteTokens: 0 };

  it('getTtlMs 长档（1h）按 90% 排程到 3240s，且流式相位 60 分钟窗内可排', () => {
    let currentTime = 0;
    let timerFn: (() => void) | null = null;
    const warmer = new PromptCacheWarmer({
      getPromptTokens: () => 300_000,
      getTtlMs: () => 60 * 60_000,
      replay: async () => HIT,
      now: () => currentTime,
      setTimer: (fn, ms) => {
        timerFn = fn;
        currentTime = 0;
        return ms;
      },
      clearTimer: () => {
        timerFn = null;
      },
    });
    warmer.start('streaming');
    expect(warmer.status.state).toBe('scheduled');
    expect(warmer.status.nextWarmAt).toBe(3_240_000);
    expect(timerFn).not.toBeNull();
    warmer.cancel();
  });

  it('缺省（未注入 getTtlMs）仍按短档 5 分钟排程到 270s', () => {
    const currentTime = 0;
    const warmer = new PromptCacheWarmer({
      getPromptTokens: () => 300_000,
      replay: async () => HIT,
      now: () => currentTime,
      setTimer: (_fn, ms) => ms,
      clearTimer: () => undefined,
    });
    warmer.start('streaming');
    expect(warmer.status.nextWarmAt).toBe(270_000);
    warmer.cancel();
  });
});
