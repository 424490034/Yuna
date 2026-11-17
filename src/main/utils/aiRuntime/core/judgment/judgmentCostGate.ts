/**
 * judgmentCostGate — 判官成本门契约与记账辅助
 *
 * 口径：判官/后台判定在每次 provider 尝试前 admit、成功后 record；
 * 成本门拒付不重试（直接回退调用方默认值），避免超预算后反复付费空转。
 */

import type { AccumulatedUsage } from '../usageObserver';

/** 判官单次调用用量（与成本闸计价口径一致） */
export interface JudgmentCostUsage {
  /** 输入 token 总量 */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读 token */
  cacheReadTokens?: number;
  /** 缓存写 token */
  cacheWriteTokens?: number;
}

/** 归一化用量 → 判官成本门用量（缓存读写腿仅在非零时透出） */
export function toJudgmentCostUsage(usage: AccumulatedUsage): JudgmentCostUsage {
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    ...(usage.cachedTokens > 0 ? { cacheReadTokens: usage.cachedTokens } : {}),
    ...(usage.cachedWriteTokens > 0 ? { cacheWriteTokens: usage.cachedWriteTokens } : {}),
  };
}

/** 判官成本门拒付结论 */
export interface JudgmentCostRefusal {
  /** 触发档位（会话/单日/外部预算） */
  scope: string;
  /** 拒付时已耗 */
  spent: number;
  /** 触发的预算 */
  budget: number;
  /** 金额币种 */
  currency: string;
  /** 中文可操作提示 */
  message: string;
}

/** 判官成本门事件（判定结果为可观测事实） */
export interface JudgmentCostGateEvent {
  /** 事件动作 */
  action: 'refused' | 'recorded';
  /** 候选标识 */
  candidateId: string;
  /** 尝试序号（从 1 开始） */
  attempt: number;
  /** 拒付结论（action=refused 时存在） */
  refusal?: JudgmentCostRefusal;
  /** 成功记账用量（action=recorded 且调用方提供 usage 时存在） */
  usage?: JudgmentCostUsage;
}

/** 判官成本门契约（由接入方提供宿主实现） */
export interface JudgmentCostGate {
  /** 尝试前判定：返回拒付结论表示跳过本次模型调用 */
  admit(input: { candidateId: string; attempt: number }): JudgmentCostRefusal | undefined;
  /** 成功后记账（失败/中止尝试无 usage 时不记账） */
  record(input: { candidateId: string; attempt: number; usage?: JudgmentCostUsage }): void;
}

/** 单次判定结果（可携带用量供成本门记账） */
export interface JudgmentAttemptResult {
  /** 模型原始输出 */
  text: string;
  /** 本次调用用量（缺省不记账） */
  usage?: JudgmentCostUsage;
}

/** 判官成本门拒付错误（用于中止当前尝试且不进入重试） */
export class JudgmentCostRefusedError extends Error {
  /** 拒付结论 */
  readonly refusal: JudgmentCostRefusal;

  constructor(refusal: JudgmentCostRefusal) {
    super(refusal.message);
    this.name = 'JudgmentCostRefusedError';
    this.refusal = refusal;
  }
}

/** 识别判官成本门拒付错误 */
export function isJudgmentCostRefusedError(error: unknown): error is JudgmentCostRefusedError {
  return error instanceof JudgmentCostRefusedError;
}

/** 判定并按需抛出成本门拒付错误 */
export function admitJudgmentCost(input: {
  gate: JudgmentCostGate;
  candidateId: string;
  attempt: number;
  onEvent?: (event: JudgmentCostGateEvent) => void;
}): void {
  const refusal = input.gate.admit({
    candidateId: input.candidateId,
    attempt: input.attempt,
  });
  if (!refusal) {
    return;
  }
  input.onEvent?.({
    action: 'refused',
    candidateId: input.candidateId,
    attempt: input.attempt,
    refusal,
  });
  throw new JudgmentCostRefusedError(refusal);
}

/**
 * 执行一次带成本门的模型调用：先 admit（超预算抛拒付错误），成功后按 usage 记账。
 *
 * @param input 成本门 / 候选 / 尝试序号 / 真实调用体 / 可观测回调
 * @returns 模型原始输出
 */
export async function runJudgmentAttemptWithCost(input: {
  gate?: JudgmentCostGate;
  candidateId: string;
  attempt: number;
  run: () => Promise<string | JudgmentAttemptResult>;
  onEvent?: (event: JudgmentCostGateEvent) => void;
}): Promise<string> {
  if (input.gate) {
    admitJudgmentCost({
      gate: input.gate,
      candidateId: input.candidateId,
      attempt: input.attempt,
      ...(input.onEvent ? { onEvent: input.onEvent } : {}),
    });
  }
  const raw = await input.run();
  const result: JudgmentAttemptResult = typeof raw === 'string' ? { text: raw } : raw;
  if (input.gate) {
    recordJudgmentCost({
      gate: input.gate,
      candidateId: input.candidateId,
      attempt: input.attempt,
      ...(result.usage ? { usage: result.usage } : {}),
      ...(input.onEvent ? { onEvent: input.onEvent } : {}),
    });
  }
  return result.text;
}

/** 成功后记账并发出可观测事件 */
export function recordJudgmentCost(input: {
  gate: JudgmentCostGate;
  candidateId: string;
  attempt: number;
  usage?: JudgmentCostUsage;
  onEvent?: (event: JudgmentCostGateEvent) => void;
}): void {
  input.gate.record({
    candidateId: input.candidateId,
    attempt: input.attempt,
    ...(input.usage ? { usage: input.usage } : {}),
  });
  input.onEvent?.({
    action: 'recorded',
    candidateId: input.candidateId,
    attempt: input.attempt,
    ...(input.usage ? { usage: input.usage } : {}),
  });
}
