/**
 * goalContinuation — 轮末自动续跑守卫链与调度（IDE #scheduleGoalContinuation，PAR-52~54）
 * 守卫判定为纯函数（可测）；800ms 定时派发由 chatRpc 接线（本文件提供调度器工厂）
 */

import {
  GoalContinuationActivityMessage,
  GoalContinuationToolCallBlock,
  GoalModeState,
} from './goalModeCore';
import {
  computeGoalBudgetProgress,
  goalBudgetInputFromGoal,
  type GoalBudgetExceededReason,
} from './goalBudgetProgress';

/** 续跑守卫上下文（判定输入面） */
export interface GoalContinuationContext {
  /** 线程当前 goal 模式态（undefined=未挂载） */
  state: GoalModeState | undefined;
  /** 线程轮是否进行中（isRunning 等价 IDE agent busy） */
  isRunning: boolean;
  /** 是否有 pending 用户输入（IDE #pendingSubmittedInput 让位语义） */
  hasPendingUserInput: boolean;
  /** 续跑抑制标志（IDE #goalSuppressNextContinuation） */
  suppressNext: boolean;
  /** 是否有后台子代理/异步任务在跑（等待中不派发，也不判无进展） */
  waitingForBackgroundWork?: boolean;
}

/**
 * 稳定序列化任意值（对象键有序、数组保序；缺省值落为 null）
 * @param value 待序列化值
 */
function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const json = JSON.stringify(value);
    return json === undefined ? 'null' : json;
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableSerialize(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`)
    .join(',')}}`;
}

/**
 * 32 位 FNV-1a 摘要（稳定序列化文本到定长指纹）
 * @param input 稳定序列化文本
 */
function activityHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

/** 追加一条稳定指纹（长度 + 摘要，降低碰撞） */
function recordActivity(digests: string[], value: unknown): void {
  const serialized = stableSerialize(value);
  digests.push(`${serialized.length}:${activityHash(serialized)}`);
}

/** 判断内容块是否为工具调用块 */
function asToolCallBlock(block: unknown): GoalContinuationToolCallBlock | null {
  if (!block || typeof block !== 'object') {
    return null;
  }
  const candidate = block as {
    type?: unknown;
    name?: unknown;
    arguments?: unknown;
  };
  if (candidate.type !== 'toolCall' || typeof candidate.name !== 'string') {
    return null;
  }
  return {
    type: 'toolCall',
    name: candidate.name,
    arguments: candidate.arguments,
  };
}

/**
 * 计算一轮对话的活动指纹（assistant 工具调用 + toolResult 稳定摘要）
 * 空轮返回空串；两轮指纹相同说明本轮无新增进展
 * @param messages 本轮消息（assistant 内容块数组 / toolResult 结果面）
 */
export function goalContinuationActivity(
  messages: readonly GoalContinuationActivityMessage[],
): string {
  const digests: string[] = [];
  for (const message of messages) {
    if (message.role === 'assistant') {
      if (!Array.isArray(message.content)) {
        continue;
      }
      for (const rawBlock of message.content) {
        const block = asToolCallBlock(rawBlock);
        if (block) {
          recordActivity(digests, ['call', block.name, block.arguments]);
        }
      }
    } else if (message.role === 'toolResult') {
      recordActivity(digests, [
        'result',
        message.toolName,
        message.content,
        message.isError === true,
      ]);
    }
  }
  return digests.join(':');
}

/** 续跑进展状态（无进展抑制与上轮指纹） */
export interface GoalContinuationProgressState {
  /** 上一续跑轮活动指纹 */
  previousActivity: string | undefined;
  /** 是否抑制下一次自动续跑 */
  suppressNext: boolean;
}

/** 初始（已重新武装）进展状态 */
export const INITIAL_GOAL_CONTINUATION_PROGRESS: GoalContinuationProgressState = {
  previousActivity: undefined,
  suppressNext: false,
};

/**
 * 结算一轮后的进展状态（仅 continuation 轮比较 activity）：
 * 非续跑轮（用户消息/后台投递/任务唤醒）重新武装；续跑轮空或与上轮相同则抑制下一轮；
 * 等待后台子代理/长任务时保留上轮指纹且不抑制，避免合法长任务被误停
 * @param state 结算前状态
 * @param input 本轮是否续跑、活动指纹与后台等待标志
 */
export function settleGoalContinuationProgress(
  state: GoalContinuationProgressState,
  input: {
    isContinuationTurn: boolean;
    activity?: string;
    waitingForBackgroundWork?: boolean;
  },
): GoalContinuationProgressState {
  if (!input.isContinuationTurn) {
    return { previousActivity: undefined, suppressNext: false };
  }
  if (input.waitingForBackgroundWork) {
    return { previousActivity: state.previousActivity, suppressNext: false };
  }
  const activity = input.activity ?? '';
  return {
    previousActivity: activity,
    suppressNext:
      activity.length === 0 || activity === state.previousActivity,
  };
}

/** 线程级续跑进展登记表（派发轮末结算与守卫读取共用） */
export class GoalContinuationProgressRegistry {
  /** 线程 → 进展状态 */
  readonly #states = new Map<string, GoalContinuationProgressState>();

  /** 读取线程当前是否抑制续跑（未登记视为不抑制） */
  isSuppressed(threadId: string): boolean {
    return this.#states.get(threadId)?.suppressNext ?? false;
  }

  /**
   * 结算一轮（返回结算后是否抑制）
   * @param threadId 线程 id
   * @param input 本轮续跑/活动/后台等待输入
   */
  settle(
    threadId: string,
    input: {
      isContinuationTurn: boolean;
      activity?: string;
      waitingForBackgroundWork?: boolean;
    },
  ): boolean {
    const next = settleGoalContinuationProgress(
      this.#states.get(threadId) ?? INITIAL_GOAL_CONTINUATION_PROGRESS,
      input,
    );
    this.#states.set(threadId, next);
    return next.suppressNext;
  }

  /** 重新武装线程（清除抑制与上轮指纹） */
  reset(threadId: string): void {
    this.#states.delete(threadId);
  }
}

/** 续跑放弃原因码（超限/非 active/忙等分别可定位） */
export type GoalContinuationBlockReason =
  | 'no-goal'
  | 'disabled'
  | 'budget-exceeded'
  | 'not-active'
  | 'running'
  | 'pending-input'
  | 'suppressed'
  | 'background-work';

/** 续跑守卫判定结果（allowed=false 时给出明确原因） */
export interface GoalContinuationDecision {
  /** 是否允许续跑 */
  allowed: boolean;
  /** 放弃原因（allowed=true 时缺省） */
  reason?: GoalContinuationBlockReason;
  /** 超限的预算维度明细（reason=budget-exceeded 时提供） */
  budgetReason?: GoalBudgetExceededReason;
}

/**
 * 守卫链判定（IDE 守卫全序列等价，附带明确原因）：
 * 无 state/未启用/预算超限/非 active/忙/pending/抑制/后台任务任一命中即放弃；
 * 预算超限即使状态尚未翻转也直接阻断，避免静默继续消耗
 * @param ctx 判定上下文
 */
export function evaluateGoalContinuation(
  ctx: GoalContinuationContext,
): GoalContinuationDecision {
  if (!ctx.state) {
    return { allowed: false, reason: 'no-goal' };
  }
  if (!ctx.state.enabled) {
    return { allowed: false, reason: 'disabled' };
  }
  // info 仅运行态目标考虑预算阻断；完成/暂停等按状态机原因返回，避免原因错配
  if (
    ctx.state.goal.status === 'active' ||
    ctx.state.goal.status === 'budget-limited'
  ) {
    const budget = computeGoalBudgetProgress(
      goalBudgetInputFromGoal(ctx.state.goal),
    );
    if (budget.state === 'exceeded') {
      return {
        allowed: false,
        reason: 'budget-exceeded',
        budgetReason: budget.reason,
      };
    }
  }
  if (ctx.state.goal.status !== 'active') {
    return { allowed: false, reason: 'not-active' };
  }
  if (ctx.isRunning) {
    return { allowed: false, reason: 'running' };
  }
  if (ctx.hasPendingUserInput) {
    return { allowed: false, reason: 'pending-input' };
  }
  if (ctx.suppressNext) {
    return { allowed: false, reason: 'suppressed' };
  }
  if (ctx.waitingForBackgroundWork === true) {
    return { allowed: false, reason: 'background-work' };
  }
  return { allowed: true };
}

/**
 * 守卫链布尔判定（既有调用方兼容入口）
 * @param ctx 判定上下文
 */
export function shouldScheduleContinuation(
  ctx: GoalContinuationContext,
): boolean {
  return evaluateGoalContinuation(ctx).allowed;
}

/**
 * 消费抑制标志（置位读取后复位一次）
 * @param read 读标志
 * @param reset 复位写（缺省不写）
 */
export function consumeSuppressNext(read: () => boolean, reset?: () => void): boolean {
  const value = read();
  if (value && reset) {
    reset();
  }
  return value;
}

/** 派发回调形态（执行一次 continuation 轮） */
export type ContinuationDispatcher = (threadId: string) => void;

/** 调度器返回句柄（取消当前定时） */
export interface ContinuationScheduler {
  /** 请求一次续跑调度（守卫通过后 800ms 派发；期间可被再次请求重置） */
  schedule(threadId: string): void;
  /** 取消线程待派发定时（abort/新用户消息时调用） */
  cancel(threadId: string): void;
}

/**
 * 构建续跑调度器（800ms 定时 + 派发前状态复核，IDE 双重复核语义）
 * @param deps.evaluate 派发前复核（返回最新守卫判定）
 * @param deps.dispatch 派发回调
 * @param deps.setTimeoutImpl 定时注入（测试用即时/受控替身）
 * @param delayMs 延迟毫秒（缺省 800）
 */
export function createContinuationScheduler(deps: {
  evaluate: (threadId: string) => boolean;
  dispatch: ContinuationDispatcher;
  setTimeoutImpl?: (
    fn: () => void,
    ms: number,
  ) => unknown;
  delayMs?: number;
}): ContinuationScheduler {
  const timers = new Map<string, unknown>();
  const setTimer =
    deps.setTimeoutImpl ??
    ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const delay = deps.delayMs ?? 800;
  return {
    schedule(threadId: string): void {
      // info 重复请求先取消旧定时（IDE #cancelGoalContinuation 相同）
      this.cancel(threadId);
      const timer = setTimer(() => {
        timers.delete(threadId);
        // info 派发前状态复核（IDE 定时器回调内二次守卫）
        if (!deps.evaluate(threadId)) {
          return;
        }
        deps.dispatch(threadId);
      }, delay);
      timers.set(threadId, timer);
    },
    cancel(threadId: string): void {
      const timer = timers.get(threadId);
      if (timer !== undefined) {
        clearTimeout(timer as ReturnType<typeof setTimeout>);
        timers.delete(threadId);
      }
    },
  };
}
