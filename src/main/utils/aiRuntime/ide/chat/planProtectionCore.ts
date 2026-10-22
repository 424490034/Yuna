/**
 * planProtectionCore — 计划执行期保护纯核心。
 *
 * 计划进入执行态后，任何改写计划的工具调用一律拦截；
 * 其余阶段按阶段语义放行：草稿/待审批可编辑草稿，已批准可撤销批准。
 */

import type { PlanState } from './planStateCore';

/** 计划改写动作类型 */
export type PlanMutationKind =
  | 'edit_draft'
  | 'submit_draft'
  | 'revoke_approval'
  | 'rewrite_plan'
  | 'none';

/** 计划改写描述 */
export interface PlanMutation {
  /** 动作类型 */
  kind: PlanMutationKind;
  /** 触发改写的工具名 */
  toolName?: string;
  /** 改写指向的计划 id（缺省视为当前计划） */
  planId?: string;
}

/** 守卫结论 */
export interface PlanGuardResult {
  /** 是否放行 */
  allowed: boolean;
  /** 拦截原因 */
  reason?: string;
}

/** 会改动计划内容的动作 */
const PLAN_CONTENT_MUTATIONS: readonly PlanMutationKind[] = [
  'edit_draft',
  'submit_draft',
  'rewrite_plan',
];

/** 工具名 → 动作类型映射 */
const MUTATION_TOOL_KINDS: Record<string, PlanMutationKind> = {
  plan_submit_draft: 'submit_draft',
  submit_plan_draft: 'submit_draft',
  plan_edit_draft: 'edit_draft',
  edit_plan_draft: 'edit_draft',
  plan_update_draft: 'edit_draft',
  plan_revoke_approval: 'revoke_approval',
  revoke_plan_approval: 'revoke_approval',
  plan_rewrite: 'rewrite_plan',
  rewrite_plan: 'rewrite_plan',
  plan_write: 'rewrite_plan',
};

/** 按工具名判定计划改写动作类型 */
export function classifyPlanMutation(toolName: string): PlanMutationKind {
  return MUTATION_TOOL_KINDS[toolName.trim().toLowerCase()] ?? 'none';
}

/**
 * 计划改写守卫：
 * 执行态拒绝一切计划改写；终态（已完成/已驳回）同样拒绝；
 * 已批准态允许撤销批准，但改写内容需先撤销批准；
 * 草稿与待审批态允许编辑草稿。
 */
export function guardPlanMutation(state: PlanState, mutation: PlanMutation): PlanGuardResult {
  if (mutation.kind === 'none') {
    return { allowed: true };
  }
  if (mutation.planId && mutation.planId !== state.planId) {
    return { allowed: true };
  }
  if (state.phase === 'executing') {
    return { allowed: false, reason: '计划处于执行阶段，禁止工具改写计划' };
  }
  if (state.phase === 'completed' || state.phase === 'rejected') {
    return { allowed: false, reason: `计划已处于「${state.phase}」终态，禁止改写计划` };
  }
  if (mutation.kind === 'revoke_approval') {
    if (state.phase === 'approved') {
      return { allowed: true };
    }
    return { allowed: false, reason: '计划尚未批准，无需撤销批准' };
  }
  if (PLAN_CONTENT_MUTATIONS.includes(mutation.kind) && state.phase === 'approved') {
    return { allowed: false, reason: '计划已批准，改写前需先撤销批准' };
  }
  return { allowed: true };
}
