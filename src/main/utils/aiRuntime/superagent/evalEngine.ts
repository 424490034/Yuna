// info Eval 批处理与 Decision 记录：同 Thread 合批 → gate → 候选 → deadline → 超时重排
// info Engine 的一部分：同步执行，事务由调用方包裹（本层只做状态写入）

import {
  deadlineAfterDelivery,
  deadlineAfterResume,
  isEvalDelivered,
  isEvalOverdue,
  onEvalTimeout,
  type Decision,
  type DecisionKind,
  type Evaluation,
  type ThreadEvalState,
} from './evalCore';
import type { GateBasis, GateResult, GateStrength } from './gateCore';
import type { SuperAgentDomainStore } from './domainStore';
import type { SaReason } from '../../../../shared/ide/superagent/codes';
import { keyOf } from './idsCore';

/** 待评估批次的候选（gate 通过） */
export interface EvalCandidate {
  /** Trigger id */
  triggerId: string;
  /** 所属 Thread */
  threadKey: string;
  /** 准入结果（必须 admissible） */
  gate: GateResult;
}

/** 合批结果 */
export interface EvalBatch {
  /** 批次内的 Trigger id（按到达顺序） */
  triggerIds: string[];
  /** 批次强度（取最强的准入） */
  strength: GateStrength;
  /** 最强准入 Trigger id（建单时作为来源） */
  primaryTriggerId: string;
  /** 最强准入的发送者 */
  actor: { source: string; id: string };
  /** 最强准入的依据 */
  basis: GateBasis;
}

/** 强度排序（explicit 强于 inferred） */
const STRENGTH_RANK: Readonly<Record<GateStrength, number>> = { inferred: 1, explicit: 2 };

/**
 * 把同 Thread 的候选合为一批：强度取最强，来源取最强那条。
 * @param candidates 候选列表（同一 Thread）
 * @returns 批次；无候选返回 undefined
 */
export function batchCandidates(candidates: readonly EvalCandidate[]): EvalBatch | undefined {
  const usable = candidates.filter((item) => item.gate.admissible && item.gate.strength && item.gate.basis);
  if (usable.length === 0) {
    return undefined;
  }
  /** 最强准入候选 */
  let primary = usable[0];
  for (const item of usable) {
    if (STRENGTH_RANK[item.gate.strength as GateStrength] > STRENGTH_RANK[primary.gate.strength as GateStrength]) {
      primary = item;
    }
  }
  const strength = primary.gate.strength as GateStrength;
  return {
    triggerIds: usable.map((item) => item.triggerId),
    strength,
    primaryTriggerId: primary.triggerId,
    actor: {
      source: primary.gate.basis?.source ?? '',
      id: (primary.gate.basis?.sender as string) ?? '',
    },
    basis: primary.gate.basis as GateBasis,
  };
}

/**
 * 创建一条 Eval。
 * @param batch 批次
 * @param threadKey 所属 Thread
 * @param policyVersion 当前策略版本
 * @param timeoutMs 超时时长
 * @param now 当前时刻（ISO）
 * @returns 评估
 */
export function createEvaluation(input: {
  threadKey: string;
  batch: EvalBatch;
  policyVersion: string;
  timeoutMs: number;
  now: string;
  actor: { source: string; id: string };
}): Evaluation {
  const { threadKey, batch, policyVersion, timeoutMs, now, actor } = input;
  return {
    id: keyOf('eval', threadKey, now, ...batch.triggerIds),
    threadKey,
    triggerIds: batch.triggerIds,
    primaryTriggerId: batch.primaryTriggerId,
    strength: batch.strength,
    actor,
    basis: batch.basis,
    policyVersion,
    startedAt: now,
    deadline: new Date(Date.parse(now) + timeoutMs).toISOString(),
  };
}

/** 记录决定所需入参 */
export interface RecordDecisionInput {
  /** 来源评估 */
  evaluation: Evaluation;
  /** 决定类型 */
  kind: DecisionKind;
  /** 理由 */
  reason: SaReason[];
  /** 接单产生的工单 id */
  ticketId?: string;
  /** 审计数据 */
  audit?: Record<string, unknown>;
  /** 判定终结后的 Trigger 终态回写（由调用方注入基础存储写入；缺省不回写） */
  dispose?: (triggerIds: readonly string[]) => void;
  /** 当前时刻 */
  now: string;
}

/**
 * 记录一次判定并清空该 Thread 的评估态。
 * @param store 领域存储
 * @param input 入参
 * @returns 决定
 */
export function recordDecision(store: SuperAgentDomainStore, input: RecordDecisionInput): Decision {
  const { evaluation, kind, reason, ticketId, audit, now } = input;
  const decision: Decision = {
    id: keyOf('decision', evaluation.id, kind, now),
    evalId: evaluation.id,
    threadKey: evaluation.threadKey,
    triggerIds: evaluation.triggerIds,
    policyVersion: evaluation.policyVersion,
    at: now,
    kind,
    reason,
    strength: evaluation.strength,
    ...(ticketId ? { ticketId } : {}),
    ...(audit ? { audit } : {}),
  };
  store.insertDecision(decision);
  // info 判定一旦落库，该 Thread 的排队与超时计数即清零
  store.deleteEval(evaluation.id);
  store.upsertThreadEvalState({ threadKey: evaluation.threadKey, pending: [], expired: 0 });
  // info 批次已终结：回写 Trigger 终态，避免永远停在 evaluating
  input.dispose?.(evaluation.triggerIds);
  return decision;
}

/**
 * 处理超时的 Eval：前两次重排，第三次记 unavailable。
 * @param store 领域存储
 * @param evaluation 已超时的评估
 * @param now 当前时刻
 * @returns 处置动作
 */
export function expireEvaluation(
  store: SuperAgentDomainStore,
  evaluation: Evaluation,
  now: string,
  dispose?: (triggerIds: readonly string[]) => void,
): 'requeued' | 'unavailable' {
  const state = store.getThreadEvalState(evaluation.threadKey);
  const expired = state?.expired ?? 0;
  const outcome = onEvalTimeout(expired);

  if (outcome.action === 'requeue') {
    // info 重排：把批次内的 Trigger 放回排队，清掉当前评估
    store.upsertThreadEvalState({
      threadKey: evaluation.threadKey,
      pending: [...(state?.pending ?? []), ...evaluation.triggerIds],
      expired: outcome.expired,
      ...(state?.lastAt ? { lastAt: state.lastAt } : {}),
    });
    store.deleteEval(evaluation.id);
    return 'requeued';
  }

  recordDecision(store, {
    evaluation,
    kind: 'unavailable',
    reason: [{ code: 'timeout' }],
    ...(dispose ? { dispose } : {}),
    now,
  });
  return 'unavailable';
}

/**
 * 把候选标记为已送达评估会话（deadline 起算点）。
 * @param store 领域存储
 * @param evaluation 评估
 * @param deliveredAt 送达时刻（ISO）
 * @param timeoutMs 超时时长
 * @returns 更新后的评估
 */
export function markEvaluationDelivered(
  store: SuperAgentDomainStore,
  evaluation: Evaluation,
  deliveredAt: string,
  timeoutMs: number,
): Evaluation {
  if (isEvalDelivered(evaluation)) {
    return evaluation;
  }
  const updated: Evaluation = {
    ...evaluation,
    deliveredAt,
    deadline: deadlineAfterDelivery(evaluation.startedAt, deliveredAt, timeoutMs),
  };
  store.upsertEval(updated);
  return updated;
}

/**
 * 暂停后恢复时顺延该 Eval 的 deadline。
 * @param store 领域存储
 * @param evaluation 评估
 * @param resumedAt 恢复时刻（ISO）
 * @returns 更新后的评估
 */
export function resumeEvaluation(
  store: SuperAgentDomainStore,
  evaluation: Evaluation,
  resumedAt: string,
): Evaluation {
  const updated: Evaluation = { ...evaluation, deadline: deadlineAfterResume(evaluation, resumedAt) };
  delete updated.pausedAt;
  store.upsertEval(updated);
  return updated;
}

/**
 * 列出已超时的评估。
 * @param store 领域存储
 * @param now 当前时刻（ISO）
 * @returns 超时评估列表
 */
export function listOverdueEvaluations(store: SuperAgentDomainStore, now: string): Evaluation[] {
  return store.listEvals().filter((evaluation) => isEvalDelivered(evaluation) && isEvalOverdue(evaluation, now));
}

/**
 * 把 Thread 的排队 Trigger 追加到评估态。
 * @param store 领域存储
 * @param threadKey Thread 键
 * @param triggerIds 新增的 Trigger id
 * @param at 最新触发时刻
 */
export function queueForEval(
  store: SuperAgentDomainStore,
  threadKey: string,
  triggerIds: readonly string[],
  at: string,
): void {
  const state: ThreadEvalState = store.getThreadEvalState(threadKey) ?? {
    threadKey,
    pending: [],
    expired: 0,
  };
  store.upsertThreadEvalState({
    threadKey,
    pending: [...state.pending, ...triggerIds],
    expired: state.expired,
    lastAt: at,
  });
}
