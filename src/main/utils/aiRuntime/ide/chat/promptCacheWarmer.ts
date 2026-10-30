/**
 * promptCacheWarmer — 单条目提示词缓存预热器（洋葱圈 Core 层，配套 cacheWarmerCore）
 * 双相位模型：
 *  - streaming：轮开始即排程（90% TTL），轮内续接概率按必然计（长工具执行期间保护前缀条目）；
 *  - settle()：轮结束转 idle（mode=streaming 时直接停），空闲期按经验概率续热；
 *  - mode=off 全程停；命中续期重排，未命中/失败/取消/超窗自动停止。
 * 重放与用量探针由宿主注入（deps），核心保持会话无关与可测性。
 */

import {
  MAX_IDLE_WARMING_AGE_MS,
  MAX_WARMING_AGE_MS,
  evaluateCacheWarmingDecision,
  getCacheWarmingDelayMs,
  ANTHROPIC_PROMPT_CACHE_TTL_MS,
  type CacheWarmReplayResult,
  type PromptCacheWarmingMode,
  type PromptCacheWarmingPhase,
} from './cacheWarmerCore';
// info 策略钩子总线：A1 预热决策派发与 warm_* 观测发射（off-热路径）
import { dispatchDecision, emitObserve } from '../../core/strategy-events/strategyEventBus';
import {
  STRATEGY_DECISION_CACHE_WARMING,
  STRATEGY_OBSERVE_WARM_ABORT,
  STRATEGY_OBSERVE_WARM_HIT,
  STRATEGY_OBSERVE_WARM_MISS,
  STRATEGY_OBSERVE_WARM_SCHEDULE,
  type CacheWarmingDecisionData,
} from '../../core/strategy-events/eventTypes';

/** 预热器宿主依赖（重放与用量探针由宿主注入，核心保持会话无关） */
export interface PromptCacheWarmerDeps {
  /** 重放最近一次真实请求（须与真实请求同 model/system/tools/消息前缀以命中同一缓存键） */
  replay: () => Promise<CacheWarmReplayResult | null>;
  /** 最近一次真实请求的完整前缀体积（input + cacheRead + cacheWrite） */
  getPromptTokens: () => number;
  /** 预热模式（实时读取，设置改动即时生效；缺省 idle） */
  getMode?: () => PromptCacheWarmingMode;
  /** 缓存条目 TTL（实时读取，跟随设置域 promptCacheTtl 短/长档；缺省 5 分钟短档） */
  getTtlMs?: () => number;
  /** 时钟注入（测试用；缺省 Date.now） */
  now?: () => number;
  /** 定时器创建注入（测试用；缺省 setTimeout） */
  setTimer?: (fn: () => void, ms: number) => unknown;
  /** 定时器清除注入（测试用；缺省 clearTimeout） */
  clearTimer?: (handle: unknown) => void;
}

/** 预热器状态：inactive 未启用 / scheduled 已安排 / refreshing 重放在途 */
export type PromptCacheWarmerState = 'inactive' | 'scheduled' | 'refreshing';

/** 预热器状态快照 */
export interface PromptCacheWarmerStatus {
  state: PromptCacheWarmerState;
  /** 当前所处相位（inactive 时为最后相位） */
  phase: PromptCacheWarmingPhase;
  /** 停止原因（仅 inactive 时有值） */
  stopReason?: string;
  /** 下次预热安排时刻（仅 scheduled 时有值） */
  nextWarmAt?: number;
}

/**
 * 单条目提示词缓存预热器：start 排程首次预热，settle 转空闲相位，
 * 命中即续期重排，未命中/失败/取消/超窗/mode=off 即停。
 */
export class PromptCacheWarmer {
  private readonly deps: PromptCacheWarmerDeps;

  private state: PromptCacheWarmerState = 'inactive';

  /** 当前相位（streaming=轮内；idle=空闲） */
  private phase: PromptCacheWarmingPhase = 'streaming';

  /** 停止原因（inactive 时对外可读） */
  private reason: string | undefined;

  /** 下次预热安排时刻 */
  private nextWarmAt = 0;

  /** 本次预热序列起点（最大窗口基准） */
  private startedAt = 0;

  /** 挂起定时器句柄 */
  private timerHandle: unknown = undefined;

  /** 调度期 A1 预热决策缓存（start 派发后由总线回写；否决时不发起后续重放） */
  private strategyDecision: CacheWarmingDecisionData = {
    mode: 'idle',
    shouldWarm: true,
    reason: 'default',
  };

  /** 终态标记：停止/取消后不再接受定时器触发 */
  private stopped = true;

  constructor(deps: PromptCacheWarmerDeps) {
    this.deps = deps;
  }

  /** 读取实时模式（宿主缺省 idle） */
  private get mode(): PromptCacheWarmingMode {
    return this.deps.getMode?.() ?? 'idle';
  }

  /** 读取缓存条目 TTL（宿主缺省短档 5 分钟；长档 1h 跟随设置域） */
  private get ttlMs(): number {
    return this.deps.getTtlMs?.() ?? ANTHROPIC_PROMPT_CACHE_TTL_MS;
  }

  /**
   * 启动预热：mode=off 直接停；经济性评估通过后按指定相位排程
   * （重复调用先清理上一轮调度）
   * @param phase 起始相位（轮开始=streaming；轮结束兜底创建=idle）
   */
  start(phase: PromptCacheWarmingPhase = 'streaming'): void {
    this.cancel();
    if (this.mode === 'off') {
      this.stop('cache warming disabled');
      return;
    }
    this.phase = phase;
    const delay = getCacheWarmingDelayMs(this.ttlMs);
    if (delay === undefined) {
      this.stop('cache lifetime unavailable');
      return;
    }
    const decision = evaluateCacheWarmingDecision(this.deps.getPromptTokens(), { phase });
    if (decision.action === 'stop') {
      this.stop(
        decision.economicsAvailable
          ? 'expected savings below threshold'
          : 'cache economics unavailable',
      );
      return;
    }
    this.stopped = false;
    this.state = 'scheduled';
    this.startedAt = this.now();
    this.arm(delay);
    // info 观测：预热调度发生（相位/前缀体积；成本未发生记 0）
    emitObserve(
      STRATEGY_OBSERVE_WARM_SCHEDULE,
      { phase, promptTokens: this.deps.getPromptTokens(), costUsd: 0, reason: 'scheduled' },
      {},
    );
    // info 策略钩子 A1（cache_warming_decision）：调度期派发预热决策（不阻塞排程，
    // info start 保持同步语义）；订阅者可否决后续重放，超时/抛错由总线回退默认
    void dispatchDecision(
      STRATEGY_DECISION_CACHE_WARMING,
      { mode: this.mode, shouldWarm: true, reason: 'scheduled' },
      {},
    ).then((decision) => {
      this.strategyDecision = decision;
    });
  }

  /**
   * 轮结束收口：mode=streaming 直接停（仅保护活跃轮期）；
   * mode=idle 转空闲相位并按空闲窗口复核（超窗即停，否则沿用已排程定时器）
   */
  settle(): void {
    if (this.stopped && this.state === 'inactive') {
      return;
    }
    if (this.mode === 'off') {
      this.stop('cache warming disabled');
      return;
    }
    if (this.mode === 'streaming') {
      this.stop('agent run settled');
      return;
    }
    this.phase = 'idle';
    // info 空闲窗口复核：排程时刻已超空闲安全窗即停（空闲安全窗语义）
    const idleDeadline = this.startedAt + MAX_IDLE_WARMING_AGE_MS;
    if (this.now() >= idleDeadline) {
      this.stop('30-minute idle safety limit reached');
      return;
    }
    if (this.state === 'scheduled' && this.nextWarmAt > idleDeadline) {
      this.stop('cache entry outlives the 30-minute idle window');
    }
    // info refreshing 中：相位已转 idle，refresh 完成后的 re-arm 按空闲窗口复核
  }

  /** 取消预热（新轮次开始/宿主关闭时调用；幂等） */
  cancel(): void {
    this.clearTimer();
    this.stopped = true;
    this.state = 'inactive';
    this.reason = 'cancelled';
  }

  /** 当前状态快照 */
  get status(): PromptCacheWarmerStatus {
    return {
      state: this.state,
      phase: this.phase,
      ...(this.state === 'inactive' && this.reason ? { stopReason: this.reason } : {}),
      ...(this.state === 'scheduled' ? { nextWarmAt: this.nextWarmAt } : {}),
    };
  }

  /** 按当前相位取最大老化窗口 */
  private maxAgeMs(): number {
    return this.phase === 'streaming' ? MAX_WARMING_AGE_MS : MAX_IDLE_WARMING_AGE_MS;
  }

  /** 安排下一次重放：超出当前相位安全窗即停 */
  private arm(delayMs: number): void {
    this.clearTimer();
    this.nextWarmAt = this.now() + delayMs;
    if (this.nextWarmAt > this.startedAt + this.maxAgeMs()) {
      this.stop(
        this.phase === 'streaming'
          ? 'one-hour safety limit reached'
          : '30-minute idle safety limit reached',
      );
      return;
    }
    this.timerHandle = this.setTimerFn(() => {
      this.timerHandle = undefined;
      void this.refresh();
    }, Math.max(0, this.nextWarmAt - this.now()));
  }

  /** 执行一次重放：命中续期重排；未命中（无读取或有写入）/失败即停 */
  private async refresh(): Promise<void> {
    if (this.stopped || this.state !== 'scheduled') {
      return;
    }
    // info 定时器触发时实时复核 mode（设置页中途改为 off 即停，不发重放）
    if (this.mode === 'off') {
      this.stop('cache warming disabled');
      return;
    }
    // info 策略钩子 A1：调度期决策为否决时不发起本轮重放（合规/成本闸收口）
    if (!this.strategyDecision.shouldWarm) {
      this.stop('stopped by strategy');
      return;
    }
    this.state = 'refreshing';
    let result: CacheWarmReplayResult | null = null;
    try {
      result = await this.deps.replay();
    } catch {
      result = null;
    }
    // info 重放在途期间被取消/替换：丢弃结果不再推进状态
    if (this.stopped) {
      return;
    }
    if (!result) {
      this.stop('refresh failed');
      return;
    }
    // info 未命中判定：无读取（条目已失效）或带写入（重放重写前缀，键已漂移）——
    // info 继续预热只会每次全价重写，立即停止
    if (result.cachedTokens <= 0 || result.cachedWriteTokens > 0) {
      // info 观测：预热未命中（条目失效或键漂移）
      emitObserve(
        STRATEGY_OBSERVE_WARM_MISS,
        {
          phase: this.phase,
          promptTokens: this.deps.getPromptTokens(),
          costUsd: 0,
          reason: 'refresh missed the cache',
        },
        {},
      );
      this.stop('refresh missed the cache');
      return;
    }
    // info 观测：预热命中（条目续期成功）
    emitObserve(
      STRATEGY_OBSERVE_WARM_HIT,
      { phase: this.phase, promptTokens: this.deps.getPromptTokens(), costUsd: 0, reason: 'refresh hit' },
      {},
    );
    this.state = 'scheduled';
    this.arm(getCacheWarmingDelayMs(this.ttlMs) as number);
  }

  /** 进入终态（清定时器、记录原因） */
  private stop(reason: string): void {
    // info 观测：预热中止（cancel 例行轮换与调度闸未排程不打点；在途预热中止照常打点）
    if (reason !== 'cancelled' && this.state !== 'inactive') {
      emitObserve(
        STRATEGY_OBSERVE_WARM_ABORT,
        { phase: this.phase, promptTokens: this.deps.getPromptTokens(), costUsd: 0, reason },
        {},
      );
    }
    this.clearTimer();
    this.stopped = true;
    this.state = 'inactive';
    this.reason = reason;
  }

  /** 清除挂起定时器 */
  private clearTimer(): void {
    if (this.timerHandle !== undefined) {
      this.clearTimerFn(this.timerHandle);
      this.timerHandle = undefined;
    }
  }

  /** 时钟读取（注入回退 Date.now） */
  private get now(): () => number {
    return this.deps.now ?? Date.now;
  }

  /** 定时器创建（注入回退 setTimeout） */
  private get setTimerFn(): (fn: () => void, ms: number) => unknown {
    return this.deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  }

  /** 定时器清除（注入回退 clearTimeout） */
  private get clearTimerFn(): (handle: unknown) => void {
    return (
      this.deps.clearTimer ??
      ((handle: unknown) => clearTimeout(handle as NodeJS.Timeout))
    );
  }
}
