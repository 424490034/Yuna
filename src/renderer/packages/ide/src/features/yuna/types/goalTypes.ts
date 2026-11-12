/** 目标生命周期状态 */
export type GoalStatus = 'active' | 'budget-limited' | 'paused' | 'complete' | 'dropped';

/** 目标档案 */
export interface GoalView {
  /** 目标 id */
  id: string;
  /** 目标原文 */
  objective: string;
  /** 生命周期状态 */
  status: GoalStatus;
  /** token 预算 */
  tokenBudget?: number;
  /** 已用 token */
  tokensUsed: number;
  /** 已用墙钟秒 */
  timeUsedSeconds: number;
  /** 创建时间 */
  createdAt: number;
  /** 更新时间 */
  updatedAt: number;
}

/** 目标模式状态 */
export interface GoalModeStateView {
  /** 模式是否生效 */
  enabled: boolean;
  /** 模式阶段 */
  mode: 'active' | 'exiting';
  /** 退出原因 */
  reason?: 'completed';
  /** 当前目标 */
  goal: GoalView;
}

/** 目标状态 RPC 响应 */
export interface GoalStateRpcResponse {
  /** 是否成功 */
  ok: boolean;
  /** 当前状态 */
  state?: GoalModeStateView | null;
  /** 失败原因 */
  error?: string;
}
