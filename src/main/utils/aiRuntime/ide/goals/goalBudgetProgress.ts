/**
 * goalBudgetProgress — goal 预算进度纯计算核心
 * 按 token / cost / 时间三个维度分别计算已用、上限、剩余与百分比；
 * 有预算但缺用量记为 unknown，无预算记为 off，绝不把缺失数据当作 0
 */

import type { Goal } from './goalModeCore';

/** 预算维度种类 */
export type GoalBudgetDimensionKind = 'token' | 'cost' | 'time';

/** 单维度/汇总预算状态：off 无预算 / ok 正常 / approaching 接近上限 / exceeded 超限 / unknown 有预算缺用量 */
export type GoalBudgetState = 'off' | 'ok' | 'approaching' | 'exceeded' | 'unknown';

/** 接近上限判定阈值（已用 / 上限） */
export const GOAL_BUDGET_APPROACH_RATIO = 0.8;

/** 单维度输入（budget 缺省=无预算；used 缺省=用量未知） */
export interface GoalBudgetDimensionInput {
  /** 预算上限（有限正数才有效，其余视为无预算） */
  budget?: number;
  /** 已用量（有限非负数才有效，否则视为未知） */
  used?: number;
}

/** 单维度进度结果 */
export interface GoalBudgetDimensionProgress {
  /** 维度种类 */
  kind: GoalBudgetDimensionKind;
  /** 维度状态 */
  state: GoalBudgetState;
  /** 有效预算上限（无效或缺省为 null） */
  budget: number | null;
  /** 有效已用量（缺失为 null） */
  used: number | null;
  /** 剩余量（有预算与用量时 max(0, budget-used)，否则 null） */
  remaining: number | null;
  /** 已用百分比（四舍五入，超限可大于 100；无法计算为 null） */
  percent: number | null;
}

/** 超限原因（结构化，供续跑阻断与展示/日志使用） */
export interface GoalBudgetExceededReason {
  /** 固定原因码 */
  code: 'goal-budget-exceeded';
  /** 超限维度 */
  kind: GoalBudgetDimensionKind;
  /** 已用量 */
  used: number;
  /** 预算上限 */
  budget: number;
  /** 已用百分比 */
  percent: number;
}

/** 三维度输入面 */
export interface GoalBudgetInput {
  /** token 维度 */
  token?: GoalBudgetDimensionInput;
  /** cost 维度 */
  cost?: GoalBudgetDimensionInput;
  /** 时间维度（秒） */
  time?: GoalBudgetDimensionInput;
}

/** 汇总进度 */
export interface GoalBudgetProgress {
  /** 汇总状态 */
  state: GoalBudgetState;
  /** 三维度明细 */
  dimensions: Record<GoalBudgetDimensionKind, GoalBudgetDimensionProgress>;
  /** 超限原因（首个超限维度；未超限为 undefined） */
  reason?: GoalBudgetExceededReason;
}

/** 维度固定顺序（汇总取首个超限原因、格式化输出保持一致） */
const DIMENSION_ORDER: readonly GoalBudgetDimensionKind[] = ['token', 'cost', 'time'];

/**
 * 解析有效预算（有限且大于 0 才有效）
 * @param value 原始预算
 */
function normalizeBudget(value: number | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return null;
  }
  return value;
}

/**
 * 解析有效用量（有限且不小于 0 才有效）
 * @param value 原始用量
 */
function normalizeUsed(value: number | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return null;
  }
  return value;
}

/**
 * 计算单个维度的预算进度
 * @param kind 维度种类
 * @param input 维度输入
 */
export function computeGoalBudgetDimension(
  kind: GoalBudgetDimensionKind,
  input: GoalBudgetDimensionInput | undefined,
): GoalBudgetDimensionProgress {
  const budget = normalizeBudget(input?.budget);
  if (budget === null) {
    return { kind, state: 'off', budget: null, used: null, remaining: null, percent: null };
  }
  const used = normalizeUsed(input?.used);
  if (used === null) {
    return { kind, state: 'unknown', budget, used: null, remaining: null, percent: null };
  }
  const percent = Math.round((used / budget) * 100);
  const state: GoalBudgetState =
    used >= budget
      ? 'exceeded'
      : used >= budget * GOAL_BUDGET_APPROACH_RATIO
        ? 'approaching'
        : 'ok';
  return {
    kind,
    state,
    budget,
    used,
    remaining: Math.max(0, budget - used),
    percent,
  };
}

/**
 * 汇总三维度预算进度（超限 > 接近 > 未知 > 正常 > 无预算）
 * @param input 三维度输入
 */
export function computeGoalBudgetProgress(input: GoalBudgetInput): GoalBudgetProgress {
  const dimensions: Record<GoalBudgetDimensionKind, GoalBudgetDimensionProgress> = {
    token: computeGoalBudgetDimension('token', input.token),
    cost: computeGoalBudgetDimension('cost', input.cost),
    time: computeGoalBudgetDimension('time', input.time),
  };

  const firstExceeded = DIMENSION_ORDER.map((kind) => dimensions[kind]).find(
    (dimension) => dimension.state === 'exceeded',
  );
  if (
    firstExceeded &&
    firstExceeded.budget !== null &&
    firstExceeded.used !== null &&
    firstExceeded.percent !== null
  ) {
    const reason: GoalBudgetExceededReason = {
      code: 'goal-budget-exceeded',
      kind: firstExceeded.kind,
      used: firstExceeded.used,
      budget: firstExceeded.budget,
      percent: firstExceeded.percent,
    };
    return { state: 'exceeded', dimensions, reason };
  }

  const states = DIMENSION_ORDER.map((kind) => dimensions[kind].state);
  let state: GoalBudgetState;
  if (states.includes('approaching')) {
    state = 'approaching';
  } else if (states.includes('unknown')) {
    state = 'unknown';
  } else if (states.includes('ok')) {
    state = 'ok';
  } else {
    state = 'off';
  }
  return { state, dimensions };
}

/**
 * 由 goal 现状构造预算输入（当前仅 token 有真实预算字段；
 * 时间只有真实用量没有预算字段、成本无字段，均保持 off，不虚构上限）
 * @param goal 当前 goal
 */
export function goalBudgetInputFromGoal(goal: Goal): GoalBudgetInput {
  return {
    token: { budget: goal.tokenBudget, used: goal.tokensUsed },
    time: { used: goal.timeUsedSeconds },
  };
}

/**
 * 格式化为单行文本（展示/日志；无预算维度省略，全无预算输出 off）
 * @param progress 汇总进度
 */
export function formatGoalBudgetProgress(progress: GoalBudgetProgress): string {
  const parts = DIMENSION_ORDER.map((kind) => progress.dimensions[kind])
    .filter((dimension) => dimension.state !== 'off')
    .map((dimension) => {
      if (dimension.state === 'unknown' || dimension.percent === null) {
        return `${dimension.kind}: unknown (budget ${dimension.budget})`;
      }
      return `${dimension.kind}: ${dimension.percent}% (${dimension.state}, ${dimension.used}/${dimension.budget})`;
    });
  return parts.length > 0 ? parts.join('; ') : 'off';
}
