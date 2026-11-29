// info Eval 与 Decision 领域模型 + 批处理纯逻辑
// info 同 Thread 的多条 Trigger 合批；超时连续两次重排，第三次记 unavailable
// info 纯函数：不读写存储、不调模型

import type { SaReason } from '../../../../shared/ide/superagent/codes';
import type { GateBasis, GateStrength } from './gateCore';

/** 决定类型（accept / ignore / stop / unavailable） */
export type DecisionKind = 'accept' | 'ignore' | 'stop' | 'unavailable';

/** 一次 Eval（Thread 上的活跃评估，每 Thread 最多一个） */
export interface Evaluation {
  /** 评估 id */
  id: string;
  /** 所属 Thread */
  threadKey: string;
  /** 批次内的 Trigger id */
  triggerIds: string[];
  /** 给出该批次强度的准入 Trigger（建单时作为来源） */
  primaryTriggerId?: string;
  /** 批次强度 */
  strength: GateStrength;
  /** 最强准入 Trigger 的发送者 */
  actor: { source: string; id: string };
  /** 准入依据（接单时种入授权） */
  basis: GateBasis;
  /** 起算时的策略版本 */
  policyVersion: string;
  /** 开始时刻 */
  startedAt: string;
  /** 送达评估会话的时刻（deadline 从这里起算） */
  deliveredAt?: string;
  /** 到期时刻 */
  deadline: string;
  /** 暂停开始时刻（恢复时 deadline 顺延） */
  pausedAt?: string;
}

/** 一条决定（一次 Eval 的结论，记在 Thread 上） */
export interface Decision {
  /** 决定 id */
  id: string;
  /** 来源评估 id */
  evalId: string;
  /** 所属 Thread */
  threadKey: string;
  /** 批次内的 Trigger id */
  triggerIds: string[];
  /** 当时的策略版本 */
  policyVersion: string;
  /** 时刻 */
  at: string;
  /** 决定类型 */
  kind: DecisionKind;
  /** 理由 */
  reason: SaReason[];
  /** 批次强度 */
  strength: GateStrength;
  /** 接单产生的工单 id（kind=accept 时） */
  ticketId?: string;
  /** 审计数据（逐规则判定、方向、证据） */
  audit?: Record<string, unknown>;
  /** 人已忽略（仅 unavailable） */
  dismissed?: true;
}

/** Thread 的评估态（排队与超时计数） */
export interface ThreadEvalState {
  /** 所属 Thread */
  threadKey: string;
  /** 等待评估的 Trigger id（去抖缓冲） */
  pending: string[];
  /** 连续超时的次数（决定会清零） */
  expired: number;
  /** 最近一条 Trigger 的时刻 */
  lastAt?: string;
}

/** 超时重排上限（第三次记 unavailable） */
export const MAX_EVAL_TIMEOUTS = 2;

/** 超时处理结果 */
export type EvalTimeoutOutcome =
  | { action: 'requeue'; expired: number }
  | { action: 'unavailable'; expired: number };

/**
 * 计算一次超时后的处置。
 * info 前两次重排（expired 1→2），第三次记 unavailable。
 * @param expired 已超时次数
 * @returns 处置结果
 */
export function onEvalTimeout(expired: number): EvalTimeoutOutcome {
  const next = expired + 1;
  if (next > MAX_EVAL_TIMEOUTS) {
    return { action: 'unavailable', expired: next };
  }
  return { action: 'requeue', expired: next };
}

/**
 * 判断某 Eval 是否已过截止时间。
 * @param evaluation 评估
 * @param now 当前时刻（ISO）
 * @returns 是否超时
 */
export function isEvalOverdue(evaluation: Evaluation, now: string): boolean {
  return evaluation.deadline < now;
}

/**
 * 判断某 Eval 是否已送达评估会话。
 * info 未送达的候选永不过期，因为还没开始判定。
 * @param evaluation 评估
 * @returns 是否已送达
 */
export const isEvalDelivered = (evaluation: Evaluation): boolean => Boolean(evaluation.deliveredAt);

/**
 * 计算送达后的新的到期时刻。
 * @param startedAt 开始时刻
 * @param deliveredAt 送达时刻
 * @param timeoutMs 超时时长
 * @returns 到期时刻（ISO）
 */
export function deadlineAfterDelivery(startedAt: string, deliveredAt: string, timeoutMs: number): string {
  const from = deliveredAt || startedAt;
  return new Date(Date.parse(from) + timeoutMs).toISOString();
}

/**
 * 暂停后恢复时顺延到期时刻。
 * @param evaluation 评估
 * @param resumedAt 恢复时刻（ISO）
 * @returns 新的到期时刻（ISO）
 */
export function deadlineAfterResume(evaluation: Evaluation, resumedAt: string): string {
  if (!evaluation.pausedAt) {
    return evaluation.deadline;
  }
  const pausedMs = Math.max(0, Date.parse(resumedAt) - Date.parse(evaluation.pausedAt));
  return new Date(Date.parse(evaluation.deadline) + pausedMs).toISOString();
}
