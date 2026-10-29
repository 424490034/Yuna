/**
 * /loop 循环运行时（上限熔断 + 循环状态机）
 *
 * 口径：
 * - 上限运行态由声明 + 启动时刻派生：轮数上限叠加热总时长闸，时长上限叠加缺省轮数闸（双向兜底防空转烧钱）；
 * - 状态机按线程隔离：armed（已启动待首个体）→ running（有循环体自动续跑）→ 停轮即清除（零痕迹）；
 * - 仅线程空闲时的提交可替换循环体，执行期插话仅排队不换体（状态机不提供运行中换体入口）；
 * - 失败/中止轮为终态直接停轮；轮数/时长熔断给出结构化停止参数与可操作提示；
 * - 本模块为纯逻辑（轮间定时由调用方按 interTurnDelayMs 与派发回调实现），不触 I/O。
 */

import type { LoopConditionConfig, LoopLimitConfig } from './loopCommandCore';

/** 缺省最大轮数（未显式给轮数时的保守兜底） */
export const LOOP_DEFAULT_MAX_ROUNDS = 25;

/** 缺省总时长上限（毫秒，热总时长闸兜底） */
export const LOOP_DEFAULT_TOTAL_DURATION_MS = 2 * 60 * 60 * 1000;

/** 轮间延迟（毫秒，给用户留出插话/中止窗口） */
export const LOOP_INTER_TURN_DELAY_MS = 800;

/** 上限运行态（由声明 + 启动时刻派生） */
export interface LoopLimitRuntime {
  /** 上限种类 */
  kind: 'iterations' | 'duration';
  /** 轮数上限（时长上限时为缺省保守轮数） */
  maxRounds: number;
  /** 总时长截止时刻 */
  deadlineMs: number;
  /** 循环启动时刻 */
  startAtMs: number;
  /** 总时长上限毫秒数 */
  totalDurationMs: number;
}

/** 由声明与启动时刻派生上限运行态（双向叠加兜底闸） */
export function createLoopLimitRuntime(config: LoopLimitConfig, nowMs: number): LoopLimitRuntime {
  if (config.kind === 'iterations') {
    return {
      kind: 'iterations',
      maxRounds: config.iterations,
      deadlineMs: nowMs + LOOP_DEFAULT_TOTAL_DURATION_MS,
      startAtMs: nowMs,
      totalDurationMs: LOOP_DEFAULT_TOTAL_DURATION_MS,
    };
  }
  return {
    kind: 'duration',
    maxRounds: LOOP_DEFAULT_MAX_ROUNDS,
    deadlineMs: nowMs + config.durationMs,
    startAtMs: nowMs,
    totalDurationMs: config.durationMs,
  };
}

/** 轮次结算后的停止原因 */
export type LoopStopReason =
  | 'loop-limit-iterations'
  | 'loop-limit-duration'
  | 'loop-turn-failed'
  | 'loop-turn-aborted';

/** 循环续跑判定结论 */
export type LoopContinuationDecision =
  | { action: 'continue'; nextRound: number }
  | { action: 'stop'; stopReason: LoopStopReason; params?: Record<string, number> };

/** 续跑判定入参 */
export interface LoopContinuationInput {
  /** 本轮结算终态 */
  outcome: 'completed' | 'failed' | 'aborted';
  /** 上限运行态 */
  limit: LoopLimitRuntime;
  /** 已完成的循环轮数（本轮完成后） */
  completedRounds: number;
  /** 当前时刻 */
  nowMs: number;
}

/** 轮次结算后的继续/停止判定（失败/中止优先，轮数/时长上限次之） */
export function decideLoopContinuation(input: LoopContinuationInput): LoopContinuationDecision {
  if (input.outcome === 'failed') {
    return { action: 'stop', stopReason: 'loop-turn-failed' };
  }
  if (input.outcome === 'aborted') {
    return { action: 'stop', stopReason: 'loop-turn-aborted' };
  }
  if (input.completedRounds >= input.limit.maxRounds) {
    return {
      action: 'stop',
      stopReason: 'loop-limit-iterations',
      params: { completedRounds: input.completedRounds, maxRounds: input.limit.maxRounds },
    };
  }
  if (input.nowMs >= input.limit.deadlineMs) {
    return {
      action: 'stop',
      stopReason: 'loop-limit-duration',
      params: {
        elapsedMs: input.nowMs - input.limit.startAtMs,
        totalMs: input.limit.totalDurationMs,
      },
    };
  }
  return { action: 'continue', nextRound: input.completedRounds + 1 };
}

/** 各停止原因的可操作提示文案（占位符由结构化参数填充；供 i18n 前直显） */
const STOP_REASON_MESSAGES: Record<LoopStopReason, string> = {
  'loop-limit-iterations':
    '循环已达轮数上限（{completedRounds}/{maxRounds} 轮），已自动停止。可执行 /loop 重新开始。',
  'loop-limit-duration': '循环已达时长上限（已运行 {elapsedMin} 分钟），已自动停止。可执行 /loop 重新开始。',
  'loop-turn-failed': '循环因本轮执行失败而停止，请查看上方错误后手动重试或执行 /loop 重新开始。',
  'loop-turn-aborted': '循环已由用户中止并停止。可执行 /loop 重新开始。',
};

/** 生成停止原因的用户提示文案（结构化参数填入占位符） */
export function describeLoopStopReason(reason: LoopStopReason, params?: Record<string, number>): string {
  const template = STOP_REASON_MESSAGES[reason];
  if (!params) {
    return template;
  }
  return template
    .replace('{completedRounds}', String(params.completedRounds ?? ''))
    .replace('{maxRounds}', String(params.maxRounds ?? ''))
    .replace('{elapsedMin}', String(Math.round((params.elapsedMs ?? 0) / 60_000)));
}

/** 换体判定入参 */
export interface LoopSwapPromptInput {
  /** 提交时线程是否空闲（无运行回合且无排队派发） */
  threadIdle: boolean;
}

/** 换体判定：仅空闲提交可替换循环体；执行期插话返回否（仅排队，不换体） */
export function shouldSwapLoopPrompt(input: LoopSwapPromptInput): boolean {
  return input.threadIdle;
}

/** 循环运行态 */
export type LoopRunStatus = 'armed' | 'running';

/** 循环运行态快照（供状态行 UI / stop / status 查询） */
export interface LoopRunState {
  /** 线程 id */
  threadId: string;
  /** 运行态 */
  status: LoopRunStatus;
  /** 当前循环体提示词（armed 时尚未产生） */
  prompt?: string;
  /** 上限运行态 */
  limit?: LoopLimitRuntime;
  /** 条件循环声明（条件模式时存在；轮末据此评估续轮/停止） */
  condition?: LoopConditionConfig;
  /** 已完成轮数 */
  completedRounds: number;
}

/** 轮次结算推进结论（停轮后 state 为停轮前快照） */
export interface LoopSettleResult {
  /** 停轮前快照（无循环时为 null） */
  state: LoopRunState | null;
  /** 续跑/停止判定 */
  decision: LoopContinuationDecision;
}

/**
 * 创建线程级循环状态机（多线程隔离；纯逻辑，轮间定时由调用方实现）
 *
 * @returns 状态机实例（start / stop / onTurnSettled / onIdleSubmit / getState）
 */
export function createLoopStateMachine(): {
  /** 启动循环（armed，等待首个循环体；条件模式附带条件声明） */
  start: (threadId: string, limitConfig: LoopLimitConfig, nowMs: number, condition?: LoopConditionConfig) => LoopRunState | null;
  /** 停止循环并返回停止前快照（无循环返回 null） */
  stop: (threadId: string) => LoopRunState | null;
  /** 轮次结算推进（判定续跑或停轮；仅循环轮应调用） */
  onTurnSettled: (threadId: string, outcome: 'completed' | 'failed' | 'aborted', nowMs: number) => LoopSettleResult;
  /** 空闲提交换体/锁体（armed 首个体与空闲换体共用；运行中不得调用） */
  onIdleSubmit: (threadId: string, prompt: string) => LoopRunState | null;
  /** 查询运行态快照（无循环返回 null） */
  getState: (threadId: string) => LoopRunState | null;
} {
  const states = new Map<string, LoopRunState>();

  /** 写入快照并返回拷贝（防外部改动内部态） */
  const put = (state: LoopRunState): LoopRunState => {
    states.set(state.threadId, state);
    return { ...state };
  };

  return {
    start: (threadId, limitConfig, nowMs, condition) =>
      put({
        threadId,
        status: 'armed',
        prompt: undefined,
        limit: createLoopLimitRuntime(limitConfig, nowMs),
        ...(condition ? { condition } : {}),
        completedRounds: 0,
      }),
    stop: (threadId) => {
      const current = states.get(threadId);
      if (!current) {
        return null;
      }
      states.delete(threadId);
      return { ...current };
    },
    onTurnSettled: (threadId, outcome, nowMs) => {
      const current = states.get(threadId);
      if (!current || !current.limit) {
        return { state: null, decision: { action: 'stop', stopReason: 'loop-turn-aborted' } };
      }
      const decision = decideLoopContinuation({
        outcome,
        limit: current.limit,
        completedRounds: current.completedRounds + 1,
        nowMs,
      });
      if (decision.action === 'stop') {
        states.delete(threadId);
        return { state: { ...current }, decision };
      }
      return {
        state: put({ ...current, status: 'running', completedRounds: current.completedRounds + 1 }),
        decision,
      };
    },
    onIdleSubmit: (threadId, prompt) => {
      const current = states.get(threadId);
      if (!current || !shouldSwapLoopPrompt({ threadIdle: true })) {
        return null;
      }
      // info 空闲提交成为新循环体（armed 首个体同样走此路径）；轮数预算不清零（防换体绕过上限）
      return put({ ...current, status: 'running', prompt });
    },
    getState: (threadId) => {
      const current = states.get(threadId);
      return current ? { ...current } : null;
    },
  };
}
