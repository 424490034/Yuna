/**
 * loopGuardCore — 轮末循环护栏纯核心（洋葱圈 Core 层）
 *
 * 职责：判定本轮是否出现「模型原地空转」特征（流多次假死 / 思考内容重复），
 * 命中时阻断自动续跑——空转轮继续续跑只会徒增 token 与等待时长，不产出新进展。
 */

/** 连续流 stall 达该次数即视为空转（阻断自动续跑） */
export const STALL_CHAIN_MAX = 2;

/** 护栏判定入参 */
export interface LoopGuardInput {
  /** 本轮流 stall 次数（chunk 间隔超阈值的次数） */
  stallCount: number;
  /** 本轮是否命中思考内容重复检测 */
  thinkingLoopDetected: boolean;
}

/** 护栏提示归类（供日志与用户提示使用） */
export type LoopGuardNoticeKey = 'stall-limit' | 'thinking-loop';

/** 护栏判定结果 */
export interface LoopGuardDecision {
  /** 是否阻断自动续跑 */
  terminateContinuation: boolean;
  /** 命中原因（未命中时为空） */
  noticeKey?: LoopGuardNoticeKey;
}

/**
 * 护栏判定：思考重复优先报告；stall 次数达上限即阻断。
 */
export function evaluateLoopGuard(input: LoopGuardInput): LoopGuardDecision {
  if (input.thinkingLoopDetected) {
    return { terminateContinuation: true, noticeKey: 'thinking-loop' };
  }
  if (input.stallCount >= STALL_CHAIN_MAX) {
    return { terminateContinuation: true, noticeKey: 'stall-limit' };
  }
  return { terminateContinuation: false };
}
