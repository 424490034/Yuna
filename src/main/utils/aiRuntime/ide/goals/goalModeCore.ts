/**
 * goalModeCore — goal 主对话模式核心类型与纯函数（IDE state.ts + runtime.ts 纯函数面同形）
 * 状态机迁移与记账逻辑在 GoalModeRuntime（goalModeRuntime.ts）；本文件不碰 IO
 */

/** goal 生命周期状态（IDE Goal.status 同枚举） */
export type GoalStatus =
  | 'active'
  | 'budget-limited'
  | 'paused'
  | 'complete'
  | 'dropped';

/** goal 档案（IDE Goal 同形） */
export interface Goal {
  /** 目标 id */
  id: string;
  /** 目标原文 */
  objective: string;
  /** 生命周期状态 */
  status: GoalStatus;
  /** token 预算（未设置为无界） */
  tokenBudget?: number;
  /** 已消耗 token（goalTokenDelta 口径累计） */
  tokensUsed: number;
  /** 已消耗墙钟秒 */
  timeUsedSeconds: number;
  /** 创建时间戳（毫秒） */
  createdAt: number;
  /** 更新时间戳（毫秒） */
  updatedAt: number;
}

/** goal 主对话模式状态（IDE GoalModeState 同形） */
export interface GoalModeState {
  /** 模式是否生效（false = paused/exiting 等暂态） */
  enabled: boolean;
  /** active 正常 | exiting 完成 → 提示词面摘除 */
  mode: 'active' | 'exiting';
  /** exiting 原因（complete 时置 completed） */
  reason?: 'completed';
  /** 当前 goal */
  goal: Goal;
}

/** goal 记账事件（IDE GoalRuntimeEvent 同形） */
export type GoalRuntimeEvent =
  | { type: 'goal_updated'; goal: Goal | null; state?: GoalModeState }
  | { type: 'goal_continuation_requested'; prompt: string };

/** goal 记账口径 usage 四字段（IDE GoalTokenUsage 同形） */
export interface GoalTokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** 预算 steer 许可（allowed 可发 steer；suppressed 仅记账） */
export type GoalBudgetSteering = 'allowed' | 'suppressed';

/** 续跑轮活动指纹的 assistant 工具调用块（稳定序列化输入） */
export interface GoalContinuationToolCallBlock {
  /** 块类型固定为工具调用 */
  type: 'toolCall';
  /** 工具名 */
  name: string;
  /** 工具入参 */
  arguments: unknown;
}

/** 续跑轮活动指纹消息（assistant 工具调用 / toolResult 两类稳定摘要面） */
export interface GoalContinuationActivityMessage {
  /** 消息角色：assistant 承载工具调用；toolResult 承载工具结果 */
  role: 'assistant' | 'toolResult';
  /** assistant 内容块（数组内仅 toolCall 计入指纹） */
  content?: unknown;
  /** toolResult 工具名 */
  toolName?: string;
  /** toolResult 是否错误 */
  isError?: boolean;
}

/** 模板种类 */
export type GoalPromptKind = 'active' | 'continuation' | 'budget-limit';

/** goal 宿主接口（IDE GoalRuntimeHost 同构；threadId 维度参数化在 goalModeHost 落位） */
export interface GoalModeHost {
  /** 读当前线程模式态 */
  getState(): GoalModeState | undefined;
  /** 写模式态（内存） */
  setState(state: GoalModeState | undefined): void;
  /** 读线程累计 usage（goalTokenDelta 基线源） */
  getCurrentUsage(): GoalTokenUsage;
  /** 发 goal 事件（渲染层/审计） */
  emit(event: GoalRuntimeEvent): void | Promise<void>;
  /** 落库（goal=写档案；goal_paused=暂停写库；none=仅内存） */
  persist(mode: 'goal' | 'goal_paused' | 'none', state?: GoalModeState): void;
  /** 注入隐藏 steer 消息（continuation/budget-limit 派发） */
  sendHiddenMessage(message: {
    customType: string;
    content: string;
    deliverAs?: 'steer' | 'followUp' | 'nextTurn';
  }): Promise<void>;
  /** 时钟（测试注入） */
  now?(): number;
}

/** 生成 goal id（goal-<ts>-<rand36>；IDE Snowflake 的本仓基础设施替代） */
export function makeGoalId(now: number, rand: () => number): string {
  return `goal-${now}-${Math.floor(rand() * 36 ** 6).toString(36)}`;
}

/**
 * goal token 增量（IDE goalTokenDelta 1:1）：
 * input/cacheWrite/output 正增量求和；cacheRead 排除（复用前缀非新增消耗）
 */
export function goalTokenDelta(
  current: GoalTokenUsage,
  baseline: GoalTokenUsage,
): number {
  return (
    Math.max(0, current.input - baseline.input) +
    Math.max(0, current.cacheWrite - baseline.cacheWrite) +
    Math.max(0, current.output - baseline.output)
  );
}

/** 剩余 token（无预算 → null；有预算 → max(0, budget-used)） */
export function remainingTokens(goal: Goal | null | undefined): number | null {
  if (!goal || goal.tokenBudget === undefined) {
    return null;
  }
  return Math.max(0, goal.tokenBudget - goal.tokensUsed);
}

/** 预算校验（非整数或非正抛错） */
export function validateTokenBudget(tokenBudget: number | undefined): void {
  if (
    tokenBudget !== undefined &&
    (!Number.isInteger(tokenBudget) || tokenBudget <= 0)
  ) {
    throw new Error(
      'goal token_budget must be a positive integer when provided',
    );
  }
}

/** 是否参与记账（active/budget-limited） */
export function isAccountingStatus(goal: Goal): boolean {
  return goal.status === 'active' || goal.status === 'budget-limited';
}

/** 预算是否已耗尽（有预算且已用量达到/超过预算） */
export function isBudgetExhausted(goal: Goal): boolean {
  return goal.tokenBudget !== undefined && goal.tokensUsed >= goal.tokenBudget;
}

/** 预算报告文本（complete 时回传模型的收口报告） */
export function completionBudgetReport(goal: Goal): string | null {
  const parts: string[] = [];
  if (goal.tokenBudget !== undefined) {
    parts.push(`tokens used: ${goal.tokensUsed} of ${goal.tokenBudget}`);
  }
  if (goal.timeUsedSeconds > 0) {
    parts.push(`time used: ${goal.timeUsedSeconds} seconds`);
  }
  if (parts.length === 0) {
    return null;
  }
  return `Goal achieved. Report final budget usage to the user: ${parts.join('; ')}.`;
}
