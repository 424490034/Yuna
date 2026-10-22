/**
 * planApprovalCore — 计划审批门纯核心。
 *
 * 仅处于待审批阶段的计划可被批准或驳回；批准必须携带批准主体。
 * 未批准的计划无法通过本门进入执行态。
 */

import { transitionPlan, type PlanState, type PlanTransitionResult } from './planStateCore';

/** 审批请求 */
export interface PlanApprovalRequest {
  /** 是否批准（false 表示驳回） */
  approved: boolean;
  /** 批准主体（批准时必填） */
  approvedBy?: string;
  /** 处理时间戳 */
  now?: number;
}

/** 解析审批请求：非待审批态一律拒绝处理 */
export function resolvePlanApproval(
  state: PlanState,
  request: PlanApprovalRequest,
): PlanTransitionResult {
  if (state.phase !== 'pending_approval') {
    return {
      ok: false,
      state,
      reason: `计划当前处于「${state.phase}」，不在待审批阶段，无法处理审批`,
    };
  }
  if (!request.approved) {
    return transitionPlan(state, 'rejected', { now: request.now });
  }
  return transitionPlan(state, 'approved', {
    approvedBy: request.approvedBy,
    now: request.now,
  });
}

/** 计划是否已获批准（已批准、执行中、已完成视为已批准） */
export function isPlanApproved(state: PlanState): boolean {
  return state.phase === 'approved' || state.phase === 'executing' || state.phase === 'completed';
}
