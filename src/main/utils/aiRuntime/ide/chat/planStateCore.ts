/**
 * planStateCore — 计划模式状态机纯核心。
 *
 * 阶段流转：草稿 → 待审批 → 已批准 → 执行中 → 已完成，待审批可驳回。
 * 非法迁移一律返回 ok=false 与原因，不抛异常，便于工具层直接转成错误文案。
 */

/** 计划阶段 */
export type PlanPhase =
  | 'draft'
  | 'pending_approval'
  | 'approved'
  | 'executing'
  | 'completed'
  | 'rejected';

/** 计划状态 */
export interface PlanState {
  /** 当前阶段 */
  phase: PlanPhase;
  /** 计划 id */
  planId: string;
  /** 最近更新时间 */
  updatedAt: number;
  /** 批准主体 */
  approvedBy?: string;
}

/** 迁移上下文 */
export interface PlanTransitionContext {
  /** 批准主体（进入已批准态时必填） */
  approvedBy?: string;
  /** 迁移时间戳 */
  now?: number;
}

/** 迁移结果 */
export interface PlanTransitionResult {
  /** 是否迁移成功 */
  ok: boolean;
  /** 迁移后的状态（失败时为原状态） */
  state: PlanState;
  /** 失败原因 */
  reason?: string;
}

/** 合法迁移表：key 为当前阶段，value 为允许迁移到的阶段 */
const PLAN_TRANSITIONS: Record<PlanPhase, readonly PlanPhase[]> = {
  draft: ['pending_approval'],
  pending_approval: ['approved', 'rejected'],
  approved: ['executing'],
  executing: ['completed'],
  completed: [],
  rejected: [],
};

/** 全部阶段标识 */
const PLAN_PHASES: readonly PlanPhase[] = [
  'draft',
  'pending_approval',
  'approved',
  'executing',
  'completed',
  'rejected',
];

/** 是否为合法阶段标识 */
export function isPlanPhase(value: unknown): value is PlanPhase {
  return typeof value === 'string' && PLAN_PHASES.includes(value as PlanPhase);
}

/** 创建计划状态：初始为草稿阶段 */
export function createPlanState(planId: string, now: number = Date.now()): PlanState {
  return {
    phase: 'draft',
    planId,
    updatedAt: now,
  };
}

/**
 * 执行计划阶段迁移：
 * 非法迁移返回 ok=false 与原因并原样返回当前状态，不抛异常；
 * 进入已批准态时必须携带批准主体。
 */
export function transitionPlan(
  state: PlanState,
  next: PlanPhase,
  context: PlanTransitionContext = {},
): PlanTransitionResult {
  const allowed = PLAN_TRANSITIONS[state.phase] ?? [];
  if (!allowed.includes(next)) {
    return {
      ok: false,
      state,
      reason: `计划阶段不允许从「${state.phase}」迁移到「${next}」`,
    };
  }
  const approvedBy = context.approvedBy?.trim();
  if (next === 'approved' && !approvedBy) {
    return {
      ok: false,
      state,
      reason: '批准计划必须指定批准主体',
    };
  }
  return {
    ok: true,
    state: {
      phase: next,
      planId: state.planId,
      updatedAt: context.now ?? Date.now(),
      approvedBy: next === 'approved' ? approvedBy : state.approvedBy,
    },
  };
}
