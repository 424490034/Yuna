/**
 * goalContinuation — 轮末自动续跑守卫链与调度（IDE #scheduleGoalContinuation，PAR-52~54）
 * 守卫判定为纯函数（可测）；800ms 定时派发由 chatRpc 接线（本文件提供调度器工厂）
 */

import { GoalModeState } from './goalModeCore';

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
}

/**
 * 守卫链判定（IDE 守卫全序列等价）：
 * state 存在且 enabled 且 status==='active' 才续；busy/pending/suppress 任一命中即放弃
 * @param ctx 判定上下文
 */
export function shouldScheduleContinuation(
  ctx: GoalContinuationContext,
): boolean {
  if (!ctx.state || !ctx.state.enabled) {
    return false;
  }
  if (ctx.state.goal.status !== 'active') {
    return false;
  }
  if (ctx.isRunning || ctx.hasPendingUserInput || ctx.suppressNext) {
    return false;
  }
  return true;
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
      // info 重复请求先取消旧定时（IDE #cancelGoalContinuation 同款）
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
