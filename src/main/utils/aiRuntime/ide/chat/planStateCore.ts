/**
 * 计划模式状态
 *
 * 口径：计划模式是一个**开关 + 计划文件路径 + 工作流 + 是否重入**的状态结构，
 * 不是审批阶段机；审批语义由计划文件本身与批准解析（`planApprovalCore`）承担。
 */

/** 计划工作流 */
export type PlanWorkflow = 'parallel' | 'iterative';

/** 计划模式状态 */
export interface PlanModeState {
  /** 是否处于计划模式 */
  enabled: boolean;
  /** 计划文件路径（`local://...` 或绝对路径） */
  planFilePath: string;
  /** 工作流（缺省按并行） */
  workflow?: PlanWorkflow;
  /** 是否为重入计划模式（继续既有计划） */
  reentry?: boolean;
}

/**
 * 创建计划模式状态
 *
 * @param planFilePath 计划文件路径
 * @param options 初始开关与工作流
 * @returns 状态（纯值）
 */
export function createPlanModeState(
  planFilePath: string,
  options?: { enabled?: boolean; workflow?: PlanWorkflow; reentry?: boolean },
): PlanModeState {
  return {
    enabled: options?.enabled === true,
    planFilePath,
    ...(options?.workflow ? { workflow: options.workflow } : {}),
    ...(options?.reentry === true ? { reentry: true } : {}),
  };
}

/**
 * 进入计划模式
 *
 * @param state 当前状态
 * @param planFilePath 计划文件路径（缺省沿用既有路径）
 * @returns 新状态
 */
export function enterPlanMode(state: PlanModeState, planFilePath?: string): PlanModeState {
  return {
    ...state,
    enabled: true,
    planFilePath: planFilePath ?? state.planFilePath,
  };
}

/**
 * 退出计划模式
 *
 * @param state 当前状态
 * @returns 新状态（保留计划路径，便于后续读取与交接）
 */
export function exitPlanMode(state: PlanModeState): PlanModeState {
  const { reentry: _reentry, ...rest } = state;
  return { ...rest, enabled: false };
}

/**
 * 设置计划工作流
 *
 * @param state 当前状态
 * @param workflow 工作流
 * @returns 新状态
 */
export function setPlanWorkflow(state: PlanModeState, workflow: PlanWorkflow): PlanModeState {
  return { ...state, workflow };
}

/**
 * 标记重入
 *
 * @param state 当前状态
 * @param reentry 是否重入
 * @returns 新状态
 */
export function setPlanReentry(state: PlanModeState, reentry: boolean): PlanModeState {
  const { reentry: _existing, ...rest } = state;
  return reentry ? { ...rest, reentry: true } : rest;
}

/**
 * 判定是否处于计划模式
 *
 * @param state 计划状态
 * @returns 是否启用
 */
export function isPlanModeEnabled(state: PlanModeState): boolean {
  return state.enabled === true;
}
