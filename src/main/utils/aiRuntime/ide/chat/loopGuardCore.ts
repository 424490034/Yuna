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

/** 思考循环纠偏重定向最大次数（超过后仍按终止处理，防止无限自愈循环） */
export const THINKING_LOOP_REDIRECT_MAX = 1;

/**
 * 是否对思考循环注入纠偏重定向（而非直接终止）：
 * 命中且未达重定向上限时返回 true，让模型在下一轮换动作自愈。
 */
export function shouldRedirectThinkingLoop(detected: boolean, attempts: number): boolean {
  return detected && attempts < THINKING_LOOP_REDIRECT_MAX;
}

/** 思考循环纠偏重定向提示（注入下一轮，促模型换动作而非原地复述） */
export const THINKING_LOOP_REDIRECT_NUDGE = [
  '检测到思考或回复内容在原地重复、没有实质进展。',
  '不要继续复述计划、摘要或意图；立即执行一个具体的下一步工具调用（最小的真实动作）。',
  '若在选项间纠结，选最保守可行的一个直接执行；若任务已完成，直接输出最终答复，不要再推理。',
].join('');

