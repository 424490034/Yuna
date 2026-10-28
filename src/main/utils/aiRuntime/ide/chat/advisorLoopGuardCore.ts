/**
 * advisorLoopGuardCore — advisor 死循环守卫的纯核（无 IO）。
 *
 * 连续多轮旁注全部为已见指纹（模型原地打转）达阈值时挂起该线程 advisor 并给出
 * 告警标记；出现新指纹立即恢复。挂起带保持期，超时自动解除（有界保护不永久静默）。
 */

/** 连续全重复轮数阈值（达阈值挂起） */
export const ADVISOR_LOOP_SUSPEND_THRESHOLD = 3;

/** 挂起保持期（毫秒，超时自动解除） */
export const ADVISOR_LOOP_SUSPEND_HOLD_MS = 10 * 60_000;

/** 单轮循环观测结果 */
export interface AdvisorLoopOutcome {
  /** 本轮新指纹旁注数 */
  produced: number;
  /** 本轮命中已见指纹的旁注数 */
  duplicated: number;
}

/** 循环守卫判定结果 */
export interface AdvisorLoopVerdict {
  /** 当前是否处于挂起 */
  suspended: boolean;
  /** 当前连续全重复轮数 */
  repeats: number;
  /** 本轮是否刚触发挂起（供调用方告警一次） */
  justSuspended: boolean;
}

/** 线程循环守卫状态 */
interface LoopGuardState {
  /** 连续全重复轮数 */
  repeats: number;
  /** 是否挂起 */
  suspended: boolean;
  /** 挂起截止时间（epoch ms） */
  suspendedUntilMs: number;
}

/** 线程 → 守卫状态表 */
const stateByThread = new Map<string, LoopGuardState>();

/**
 * 登记一轮旁注产出结果并给出判定：新指纹恢复并清零；全重复累计；达阈值挂起。
 * @param threadId 线程标识
 * @param outcome 本轮产出/重复计数
 * @param nowMs 当前时间（挂起截止时间基准，缺省取真实时钟，测试可注入）
 */
export function recordAdvisorLoopOutcome(
  threadId: string,
  outcome: AdvisorLoopOutcome,
  nowMs: number = Date.now(),
): AdvisorLoopVerdict {
  const state = stateByThread.get(threadId) ?? { repeats: 0, suspended: false, suspendedUntilMs: 0 };
  stateByThread.set(threadId, state);
  // 新指纹恢复：清零计数并解除挂起
  if (outcome.produced > 0) {
    state.repeats = 0;
    state.suspended = false;
    state.suspendedUntilMs = 0;
    return { suspended: false, repeats: 0, justSuspended: false };
  }
  // 全重复累计（已挂起时维持现状，不加闩）
  if (outcome.duplicated > 0 && !state.suspended) {
    state.repeats += 1;
    if (state.repeats >= ADVISOR_LOOP_SUSPEND_THRESHOLD) {
      state.suspended = true;
      state.suspendedUntilMs = nowMs + ADVISOR_LOOP_SUSPEND_HOLD_MS;
      return { suspended: true, repeats: state.repeats, justSuspended: true };
    }
  }
  return { suspended: state.suspended, repeats: state.repeats, justSuspended: false };
}

/**
 * 查询线程 advisor 是否挂起（超过保持期自动解除并复位）。
 * @param threadId 线程标识
 * @param nowMs 当前时间（缺省取真实时钟，测试可注入）
 */
export function isAdvisorSuspended(threadId: string, nowMs: number = Date.now()): boolean {
  const state = stateByThread.get(threadId);
  if (!state) {
    return false;
  }
  // 保持期届满：自动解除（挂起是有界保护，不是永久封禁）
  if (state.suspended && nowMs >= state.suspendedUntilMs) {
    state.suspended = false;
    state.repeats = 0;
    state.suspendedUntilMs = 0;
    return false;
  }
  return state.suspended;
}

/** 清除线程循环守卫状态（线程删除联动/测试复位） */
export function resetAdvisorLoopGuard(threadId: string): void {
  stateByThread.delete(threadId);
}
