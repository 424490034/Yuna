/**
 * goalModeRuntime — Goal 模式运行时
 * 迁移矩阵/记账/超限翻转/steer 防重发/恢复语义；
 * 设计注记：串行化记账队列省略（主进程单线程顺序调用，无并发写窗口）
 */

import {
  Goal,
  GoalModeHost,
  GoalModeState,
  GoalRuntimeEvent,
  GoalTokenUsage,
  GoalBudgetSteering,
  isAccountingStatus,
  makeGoalId,
  goalTokenDelta,
  remainingTokens,
  completionBudgetReport,
  validateTokenBudget,
  isBudgetExhausted,
} from './goalModeCore';
import { renderGoalPrompt } from './goalPrompts';
import { assertGoalTransition } from './goalTransitions';

/** 轮快照（记账基线） */
interface GoalTurnSnapshot {
  turnId: string;
  baselineUsage: GoalTokenUsage;
  activeGoalId?: string;
}

/** 墙钟快照（时间入账锚点） */
interface GoalWallClock {
  lastAccountedAt: number;
  activeGoalId?: string;
}

/** goal id 生成随机源（Snowflake 替代） */
function defaultRand(): number {
  return Math.random();
}

/** 克隆 goal（宿主写入前防共享可变引用） */
function cloneGoal(goal: Goal): Goal {
  return { ...goal };
}

/** 克隆状态 */
function cloneState(state: GoalModeState): GoalModeState {
  return { ...state, goal: cloneGoal(state.goal) };
}

export class GoalModeRuntime {
  readonly #host: GoalModeHost;
  #turnSnapshot: GoalTurnSnapshot | undefined;
  #wallClock: GoalWallClock;
  #budgetReportedFor: string | undefined;

  constructor(host: GoalModeHost) {
    this.#host = host;
    this.#wallClock = { lastAccountedAt: this.#now() };
  }

  /** 当前时间（宿主可注入时钟） */
  #now(): number {
    return this.#host.now?.() ?? Date.now();
  }

  /** 是否处于记账态（enabled + active/budget-limited） */
  #hasAccountingState(): boolean {
    const state = this.#host.getState();
    return Boolean(state?.enabled && isAccountingStatus(state.goal));
  }

  /** 读状态克隆 */
  #getStateClone(): GoalModeState | undefined {
    const state = this.#host.getState();
    return state ? cloneState(state) : undefined;
  }

  /** 只读状态窥视（goal 工具 get op 消费，IDE session.getGoalModeState 等价面） */
  peekState(): GoalModeState | undefined {
    return this.#getStateClone();
  }

  /**
   * 提交状态：setState → 可选 persist → emit goal_updated
   * @param state 新状态（undefined 清除）
   * @param options persist 模式与 emit 开关
   */
  async #commitState(
    state: GoalModeState | undefined,
    options?: { persist?: 'goal' | 'goal_paused' | 'none'; emit?: boolean },
  ): Promise<void> {
    this.#host.setState(state ? cloneState(state) : undefined);
    if (options?.persist) {
      this.#host.persist(options.persist, state);
    }
    if (options?.emit !== false) {
      await this.#host.emit({
        type: 'goal_updated',
        goal: state ? cloneGoal(state.goal) : null,
        state,
      });
    }
  }

  /** 激活记账锚点（goal 切换或 resume 时重置墙钟与轮基线） */
  #markActiveAccounting(goal: Goal, resetWallClock = false): void {
    if (resetWallClock || this.#wallClock.activeGoalId !== goal.id) {
      this.#wallClock = { lastAccountedAt: this.#now(), activeGoalId: goal.id };
    }
    if (this.#turnSnapshot) {
      this.#turnSnapshot.activeGoalId = goal.id;
      this.#turnSnapshot.baselineUsage = { ...this.#host.getCurrentUsage() };
    }
  }

  /** 清除记账锚点 */
  #clearActiveAccounting(): void {
    this.#wallClock = { lastAccountedAt: this.#now() };
    if (this.#turnSnapshot) {
      this.#turnSnapshot.activeGoalId = undefined;
    }
  }

  /** 轮开始：记录记账基线并归属当前 goal（非记账态内部早退） */
  onTurnStart(turnId: string, baselineUsage: GoalTokenUsage): void {
    this.#turnSnapshot = { turnId, baselineUsage: { ...baselineUsage } };
    const state = this.#host.getState();
    if (state?.enabled && isAccountingStatus(state.goal)) {
      this.#turnSnapshot.activeGoalId = state.goal.id;
      if (this.#wallClock.activeGoalId !== state.goal.id) {
        this.#wallClock = { lastAccountedAt: this.#now(), activeGoalId: state.goal.id };
      }
    }
  }

  /** 工具完成：goal 工具自身跳过；其余 flush（steering allowed）（IDE onToolCompleted） */
  async onToolCompleted(toolName: string): Promise<void> {
    if (toolName === 'goal') {
      return;
    }
    if (!this.#hasAccountingState()) {
      return;
    }
    await this.flushUsage('allowed');
  }

  /** goal 工具完成：flush（suppressed 不触发 steer）（IDE onGoalToolCompleted） */
  async onGoalToolCompleted(): Promise<void> {
    if (!this.#hasAccountingState()) {
      return;
    }
    await this.flushUsage('suppressed');
  }

  /** 轮正常结束：收账清快照（IDE onAgentEnd） */
  async onAgentEnd(): Promise<void> {
    if (!this.#hasAccountingState()) {
      this.#turnSnapshot = undefined;
      return;
    }
    await this.flushUsage('suppressed');
    this.#turnSnapshot = undefined;
  }

  /** 任务中断：收账 + interrupted 时 active 转 paused（IDE onTaskAborted） */
  async onTaskAborted(
    reason?: 'interrupted' | 'internal',
  ): Promise<void> {
    const state = this.#host.getState();
    const needsAccounting = state?.enabled && isAccountingStatus(state.goal);
    const needsPause =
      reason === 'interrupted' && state?.enabled && state.goal.status === 'active';
    if (!needsAccounting && !needsPause) {
      this.#turnSnapshot = undefined;
      return;
    }
    await this.flushUsage('suppressed');
    this.#turnSnapshot = undefined;
    if (reason !== 'interrupted') {
      return;
    }
    const cloned = this.#getStateClone();
    if (!cloned?.enabled || cloned.goal.status !== 'active') {
      return;
    }
    cloned.enabled = false;
    cloned.goal.status = 'paused';
    cloned.goal.updatedAt = this.#now();
    this.#clearActiveAccounting();
    this.#budgetReportedFor = undefined;
    await this.#commitState(cloned, { persist: 'goal_paused' });
  }

  /** 线程恢复：preserveActiveGoal 保 active 重挂；缺省 active→paused（IDE onThreadResumed） */
  async onThreadResumed(
    options?: { preserveActiveGoal?: boolean },
  ): Promise<GoalModeState | undefined> {
    const state = this.#getStateClone();
    if (!state) {
      return undefined;
    }
    if (
      options?.preserveActiveGoal &&
      state.enabled &&
      state.goal.status === 'active'
    ) {
      this.#markActiveAccounting(state.goal, true);
      await this.#commitState(state, { emit: true });
      return state;
    }
    if (state.goal.status === 'active') {
      state.enabled = false;
      state.goal.status = 'paused';
      state.goal.updatedAt = this.#now();
      this.#clearActiveAccounting();
      this.#budgetReportedFor = undefined;
      await this.#commitState(state, { persist: 'goal_paused' });
      return state;
    }
    if (state.enabled && isAccountingStatus(state.goal)) {
      this.#markActiveAccounting(state.goal);
    } else {
      this.#clearActiveAccounting();
    }
    await this.#commitState(state, { emit: true });
    return state;
  }

  /**
   * usage 增量入账（IDE #flushUsageLocked 语义）：
   * 双归属校验 → token/墙钟增量 → 超限翻转 → baseline 前移 → 条件落库 → steer
   * @param steering allowed 时超限首次翻转发 steer
   * @param currentUsage 当前 usage（缺省读宿主）
   */
  async flushUsage(
    steering: GoalBudgetSteering,
    currentUsage: GoalTokenUsage = this.#host.getCurrentUsage(),
  ): Promise<void> {
    const state = this.#getStateClone();
    if (!state?.enabled || !isAccountingStatus(state.goal)) {
      return;
    }
    if (
      this.#turnSnapshot?.activeGoalId !== state.goal.id &&
      this.#wallClock.activeGoalId !== state.goal.id
    ) {
      return;
    }

    const tokenDelta =
      this.#turnSnapshot?.activeGoalId === state.goal.id
        ? goalTokenDelta(currentUsage, this.#turnSnapshot.baselineUsage)
        : 0;
    const wallSeconds =
      this.#wallClock.activeGoalId === state.goal.id
        ? Math.max(
            0,
            Math.floor((this.#now() - this.#wallClock.lastAccountedAt) / 1000),
          )
        : 0;
    if (tokenDelta <= 0 && wallSeconds <= 0) {
      return;
    }

    state.goal.tokensUsed += tokenDelta;
    state.goal.timeUsedSeconds += wallSeconds;
    state.goal.updatedAt = this.#now();
    const flippedToBudgetLimited =
      state.goal.tokenBudget !== undefined &&
      state.goal.tokensUsed >= state.goal.tokenBudget &&
      state.goal.status === 'active';
    if (flippedToBudgetLimited) {
      state.goal.status = 'budget-limited';
    }

    if (this.#turnSnapshot?.activeGoalId === state.goal.id) {
      this.#turnSnapshot.baselineUsage = { ...currentUsage };
    }
    if (this.#wallClock.activeGoalId === state.goal.id && wallSeconds > 0) {
      this.#wallClock.lastAccountedAt += wallSeconds * 1000;
    }
    const shouldPersist = tokenDelta > 0 || flippedToBudgetLimited;
    await this.#commitState(state, {
      persist: shouldPersist ? 'goal' : undefined,
    });

    if (state.goal.status !== 'budget-limited') {
      this.#budgetReportedFor = undefined;
    }
    if (
      steering === 'allowed' &&
      flippedToBudgetLimited &&
      this.#budgetReportedFor !== state.goal.id
    ) {
      await this.#sendBudgetLimitSteer(state.goal);
    }
  }

  /** 创建 goal（IDE createGoal 1:1；id 用本仓生成器） */
  async createGoal(input: {
    objective: string;
    tokenBudget?: number;
  }): Promise<GoalModeState> {
    const objective = input.objective.trim();
    if (!objective) {
      throw new Error('objective is required when op=create');
    }
    validateTokenBudget(input.tokenBudget);
    const existing = this.#host.getState();
    if (
      existing?.goal &&
      existing.goal.status !== 'dropped' &&
      existing.goal.status !== 'complete'
    ) {
      throw new Error(
        'cannot create a new goal because this session already has a goal',
      );
    }
    const now = this.#now();
    const goal: Goal = {
      id: makeGoalId(now, defaultRand),
      objective,
      status: 'active',
      tokenBudget: input.tokenBudget,
      tokensUsed: 0,
      timeUsedSeconds: 0,
      createdAt: now,
      updatedAt: now,
    };
    const state: GoalModeState = { enabled: true, mode: 'active', goal };
    this.#budgetReportedFor = undefined;
    this.#markActiveAccounting(goal);
    await this.#commitState(state, { persist: 'goal' });
    return cloneState(state);
  }

  /** 恢复 paused goal（IDE resumeGoal 1:1；已耗尽预算保持 budget-limited，待改预算后复活） */
  async resumeGoal(): Promise<GoalModeState> {
    const state = this.#getStateClone();
    if (!state?.goal) {
      throw new Error('No paused goal.');
    }
    if (state.goal.status === 'complete') {
      throw new Error('Goal is already complete.');
    }
    assertGoalTransition(state.goal.status, 'active');
    state.enabled = true;
    state.mode = 'active';
    state.reason = undefined;
    // info 已耗尽预算跨暂停/恢复保持耗尽：只有提高预算（onBudgetMutated）才重新激活
    state.goal.status = isBudgetExhausted(state.goal) ? 'budget-limited' : 'active';
    state.goal.updatedAt = this.#now();
    this.#budgetReportedFor = undefined;
    this.#markActiveAccounting(state.goal);
    await this.#commitState(state, { persist: 'goal' });
    return cloneState(state);
  }

  /**
   * 预算变更（用户/命令通道调整 token 预算）：
   * 收账 → 写新预算 → 耗尽则落 budget-limited 并 steer，提高预算则复活为 active。
   * @param newBudget 新预算（undefined = 取消预算）
   * @returns 变更后的状态；无 goal 返回 undefined
   */
  async onBudgetMutated(newBudget: number | undefined): Promise<GoalModeState | undefined> {
    validateTokenBudget(newBudget);
    this.#budgetReportedFor = undefined;
    await this.flushUsage('suppressed');
    const state = this.#getStateClone();
    if (!state?.goal) {
      return undefined;
    }
    state.goal.tokenBudget = newBudget;
    state.goal.updatedAt = this.#now();
    let shouldSteer = false;
    if (newBudget !== undefined && isBudgetExhausted(state.goal)) {
      if (state.goal.status === 'active') {
        state.goal.status = 'budget-limited';
        shouldSteer = true;
      }
    } else if (state.goal.status === 'budget-limited') {
      state.goal.status = 'active';
      state.enabled = true;
      this.#markActiveAccounting(state.goal);
    }
    await this.#commitState(state, { persist: state.enabled ? 'goal' : 'goal_paused' });
    if (shouldSteer) {
      await this.#sendBudgetLimitSteer(state.goal);
    }
    return cloneState(state);
  }

  /** 暂停 goal（IDE pauseGoal 1:1） */
  async pauseGoal(): Promise<GoalModeState | undefined> {
    await this.flushUsage('suppressed');
    const state = this.#getStateClone();
    if (!state?.goal) {
      return undefined;
    }
    if (state.goal.status !== 'paused') {
      assertGoalTransition(state.goal.status, 'paused');
    }
    state.enabled = false;
    state.mode = 'active';
    state.reason = undefined;
    if (
      state.goal.status === 'active' ||
      state.goal.status === 'budget-limited'
    ) {
      state.goal.status = 'paused';
    }
    state.goal.updatedAt = this.#now();
    this.#clearActiveAccounting();
    this.#budgetReportedFor = undefined;
    await this.#commitState(state, { persist: 'goal_paused' });
    return cloneState(state);
  }

  /** 丢弃 goal（IDE dropGoal 1:1：emit dropped → 清 state，不落库档案态） */
  async dropGoal(): Promise<Goal | undefined> {
    await this.flushUsage('suppressed');
    const state = this.#getStateClone();
    if (!state?.goal) {
      return undefined;
    }
    assertGoalTransition(state.goal.status, 'dropped');
    const dropped: Goal = { ...state.goal, status: 'dropped', updatedAt: this.#now() };
    this.#clearActiveAccounting();
    this.#budgetReportedFor = undefined;
    await this.#host.emit({
      type: 'goal_updated',
      goal: dropped,
      state: { ...state, enabled: false, goal: dropped },
    });
    await this.#commitState(undefined, { persist: 'none', emit: false });
    return dropped;
  }

  /** 模型通道完成 goal（IDE completeGoalFromTool 1:1） */
  async completeGoalFromTool(): Promise<Goal> {
    await this.flushUsage('suppressed');
    const state = this.#getStateClone();
    if (!state?.goal) {
      throw new Error('cannot complete goal because no goal is active');
    }
    if (state.goal.status === 'complete') {
      throw new Error('goal is already complete');
    }
    if (state.goal.status === 'dropped') {
      throw new Error('cannot complete a dropped goal');
    }
    assertGoalTransition(state.goal.status, 'complete');
    state.enabled = false;
    state.goal.status = 'complete';
    state.goal.updatedAt = this.#now();
    state.mode = 'exiting';
    state.reason = 'completed';
    this.#clearActiveAccounting();
    this.#budgetReportedFor = undefined;
    await this.#commitState(state, { persist: 'goal' });
    return cloneGoal(state.goal);
  }

  /** active 提示词（enabled+active 才渲染） */
  buildActivePrompt(): string | undefined {
    const state = this.#host.getState();
    return state?.enabled && state.goal.status === 'active'
      ? renderGoalPrompt('active', state.goal)
      : undefined;
  }

  /** continuation 提示词（enabled+active 才渲染） */
  buildContinuationPrompt(): string | undefined {
    const state = this.#host.getState();
    return state?.enabled && state.goal.status === 'active'
      ? renderGoalPrompt('continuation', state.goal)
      : undefined;
  }

  /** budget-limit steer 派发（budgetReportedFor 防重发） */
  async #sendBudgetLimitSteer(goal: Goal): Promise<void> {
    if (this.#budgetReportedFor === goal.id) {
      return;
    }
    this.#budgetReportedFor = goal.id;
    await this.#host.sendHiddenMessage({
      customType: 'goal-budget-limit',
      content: renderGoalPrompt('budget-limit', goal),
      deliverAs: 'steer',
    });
  }
}

/** 导出 remainingTokens 转发（goalTool 消费） */
export { remainingTokens, completionBudgetReport };

/** 事件类型转发（宿主 emit 消费方类型面） */
export type { GoalRuntimeEvent };
