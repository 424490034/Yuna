import { NodeIPCServerUrl } from '../../../consts/router';
import { StrategyModel } from '../../../store/groupChat/strategyModel';
import type { StrategyHistorySql } from '../../../store/groupChat/strategyModel';
import { RoomModel } from '../../../store/groupChat/roomModel';
import { TaskModel } from '../../../store/groupChat/taskModel';
import type { LogicFuncProps } from '../../index';

/* 内置策略配置 */
const BUILTIN_STRATEGIES = [
  {
    id: 'auto',
    name: 'auto',
    displayName: '自动编排',
    description: '系统根据任务依赖关系自动选择最优执行顺序和并发度',
    icon: '🤖',
    type: 'auto',
    defaultMaxConcurrency: 3,
    supportsManualTrigger: false,
    supportsDynamicSwitch: true,
    params: [],
    applicableScenarios: ['大多数场景', '不确定任务依赖关系时'],
  },
  {
    id: 'sequential',
    name: 'sequential',
    displayName: '顺序执行',
    description: '按子任务顺序逐个执行，适合有严格前后依赖的任务',
    icon: '📋',
    type: 'sequential',
    defaultMaxConcurrency: 1,
    supportsManualTrigger: false,
    supportsDynamicSwitch: true,
    params: [],
    applicableScenarios: ['严格依赖链', '需要逐步验证的场景'],
  },
  {
    id: 'parallel',
    name: 'parallel',
    displayName: '并行执行',
    description: '所有子任务同时执行，适合无依赖关系的独立任务',
    icon: '⚡',
    type: 'parallel',
    defaultMaxConcurrency: 5,
    supportsManualTrigger: false,
    supportsDynamicSwitch: true,
    params: [
      { key: 'maxConcurrency', displayName: '最大并发数', type: 'number' as const, defaultValue: 5, minValue: 1, maxValue: 10, description: '同时执行的最大子任务数' },
    ],
    applicableScenarios: ['独立子任务', '需要快速完成时'],
  },
  {
    id: 'manual',
    name: 'manual',
    displayName: '手动触发',
    description: '由用户手动触发每个子任务的执行，完全控制执行节奏',
    icon: '👆',
    type: 'manual',
    defaultMaxConcurrency: 1,
    supportsManualTrigger: true,
    supportsDynamicSwitch: true,
    params: [],
    applicableScenarios: ['需要人工审核', '调试和测试场景'],
  },
];

/* 模型时间估算系数（参照CrewAI Task预估模型 + LangGraph执行时间预测） */
const MODEL_TIME_COEFFICIENT: Record<string, number> = {
  standard: 15,
  advanced: 25,
  premium: 35,
};

/* 默认描述长度（当子任务无描述时使用） */
const DEFAULT_DESC_LENGTH_FOR_ESTIMATE = 50;

/* 顺序策略上下文切换开销(ms) */
const CONTEXT_SWITCH_OVERHEAD_MS = 500;

/* 每个待处理子任务估算时间(s) */
const ESTIMATED_SECONDS_PER_PENDING_TASK = 60;

/* 策略路由处理 */
export const groupChatStrategyRoutes = {
  /* 获取可用策略列表 */
  [NodeIPCServerUrl.OpenClawGroupChatStrategyList]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'STRATEGY_ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'STRATEGY_ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    const current = await StrategyModel.queryCurrentStrategy(data.roomId);
    const currentStrategyId = current?.strategyId ?? 'auto';
    return {
      success: true,
      data: { strategies: BUILTIN_STRATEGIES, currentStrategyId },
      error: null,
    };
  },

  /* 获取当前策略 */
  [NodeIPCServerUrl.OpenClawGroupChatStrategyCurrent]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'STRATEGY_ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    const current = await StrategyModel.queryCurrentStrategy(data.roomId);
    const strategyId = current?.strategyId ?? 'auto';
    const builtin = BUILTIN_STRATEGIES.find((s) => s.id === strategyId) ?? BUILTIN_STRATEGIES[0];
    const runtimeParams = current?.runtimeParams ? JSON.parse(current.runtimeParams) : {};
    return {
      success: true,
      data: {
        strategy: builtin,
        runtimeParams,
        currentConcurrency: 0,
        effectiveSince: current?.effectiveSince ?? Date.now(),
        canSwitch: true,
        cannotSwitchReason: null,
      },
      error: null,
    };
  },

  /* 切换编排策略 */
  [NodeIPCServerUrl.OpenClawGroupChatStrategySwitch]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    targetStrategyId: string;
    runtimeParams?: Record<string, string | number | boolean>;
    switchMode: string;
    confirmed: boolean;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId || !data.targetStrategyId) {
      return { success: false, data: null, error: { code: 'STRATEGY_INVALID_PARAMS', message: 'STRATEGY_INVALID_PARAMS' } };
    }
    const target = BUILTIN_STRATEGIES.find((s) => s.id === data.targetStrategyId);
    if (!target) {
      return { success: false, data: null, error: { code: 'STRATEGY_NOT_FOUND', message: '策略不存在' } };
    }
    const current = await StrategyModel.queryCurrentStrategy(data.roomId);
    if (current?.strategyId === data.targetStrategyId) {
      return { success: false, data: null, error: { code: 'STRATEGY_SAME_AS_CURRENT', message: 'STRATEGY_SAME_AS_CURRENT' } };
    }
    if (!data.confirmed) {
      return { success: false, data: null, error: { code: 'STRATEGY_CONFIRM_REQUIRED', message: 'STRATEGY_CONFIRM_REQUIRED' } };
    }
    const now = Date.now();
    /* 创建变更历史 */
    await StrategyModel.createHistory({
      roomId: data.roomId,
      fromStrategyId: current?.strategyId ?? null,
      fromStrategyName: current?.strategyName ?? null,
      toStrategyId: target.id,
      toStrategyName: target.name,
      switchMode: data.switchMode ?? 'immediate',
      changedAt: now,
      changedBy: 'user',
      reason: '用户主动切换',
      createTime: now,
      updateTime: now,
    });
    /* 更新当前策略 */
    await StrategyModel.upsertStrategy({
      roomId: data.roomId,
      strategyId: target.id,
      strategyName: target.name,
      displayName: target.displayName,
      description: target.description,
      icon: target.icon,
      type: target.type,
      defaultMaxConcurrency: target.defaultMaxConcurrency,
      supportsManualTrigger: target.supportsManualTrigger ? 1 : 0,
      supportsDynamicSwitch: target.supportsDynamicSwitch ? 1 : 0,
      params: JSON.stringify(target.params),
      applicableScenarios: JSON.stringify(target.applicableScenarios),
      runtimeParams: data.runtimeParams ? JSON.stringify(data.runtimeParams) : null,
      effectiveSince: now,
      createTime: now,
      updateTime: now,
    });
    return {
      success: true,
      data: {
        success: true,
        newStrategy: target,
        newRuntimeParams: data.runtimeParams ?? {},
        effectiveAt: now,
        affectedRunningSubTasks: [],
      },
      error: null,
    };
  },

  /* 预览策略切换影响（参照agentUniverse的PatternFactory策略预览） */
  [NodeIPCServerUrl.OpenClawGroupChatStrategyPreview]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    targetStrategyId: string;
    runtimeParams?: Record<string, string | number | boolean>;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId || !data.targetStrategyId) {
      return { success: false, data: null, error: { code: 'STRATEGY_INVALID_PARAMS', message: 'STRATEGY_INVALID_PARAMS' } };
    }
    const target = BUILTIN_STRATEGIES.find((s) => s.id === data.targetStrategyId);
    if (!target) {
      return { success: false, data: null, error: { code: 'STRATEGY_NOT_FOUND', message: '策略不存在' } };
    }
    /* 查询当前运行中和待执行的子任务（参照AutoGen的SelectorGroupChat状态快照） */
    const runningSubTasks = await TaskModel.querySubTasksByStatus(
      data.roomId,
      'in_progress',
    );
    const pendingSubTasks = await TaskModel.querySubTasksByStatus(
      data.roomId,
      'pending',
    );
    /* 计算预估并行分组数 */
    const maxConcurrency = target.defaultMaxConcurrency;
    const parallelGroupCount = Math.ceil(pendingSubTasks.length / maxConcurrency) || 0;
    /* 估算时间变化（参照CrewAI Task预估模型 + LangGraph执行时间预测）
     * 基于子任务描述长度和模型复杂度系数计算预估耗时
     * 基础耗时 = 描述长度 * 模型系数(ms/字符)
     */
    const defaultCoeff = MODEL_TIME_COEFFICIENT.standard;
    const estimateSubTaskTime = (st: { description?: string; estimatedDurationMs?: number | null }) => {
      if (st.estimatedDurationMs && st.estimatedDurationMs > 0) return st.estimatedDurationMs;
      const descLen = (st.description ?? '').length || DEFAULT_DESC_LENGTH_FOR_ESTIMATE;
      return descLen * defaultCoeff;
    };
    const totalPendingTime = pendingSubTasks.reduce(
      (sum: number, st: { description?: string; estimatedDurationMs?: number | null }) => sum + estimateSubTaskTime(st),
      0,
    );
    let estimatedTimeDelta: number;
    if (data.targetStrategyId === 'parallel') {
      /* 并行策略：总时间 = 最大分组耗时 */
      const groupTime = Math.ceil(totalPendingTime / parallelGroupCount);
      estimatedTimeDelta = -Math.max(0, totalPendingTime - groupTime);
    } else if (data.targetStrategyId === 'sequential') {
      /* 顺序策略：总时间 = 所有子任务耗时之和 + 上下文切换开销 */
      estimatedTimeDelta = pendingSubTasks.length * CONTEXT_SWITCH_OVERHEAD_MS;
    } else {
      estimatedTimeDelta = 0;
    }
    return {
      success: true,
      data: {
        canSwitch: true,
        cannotSwitchReason: null,
        impactAnalysis: {
          affectedRunningCount: runningSubTasks.length,
          /* 返回完整的AffectedSubTask对象（包含subTaskId、title、currentStatus、handlingStrategy） */
          affectedRunningSubTasks: runningSubTasks.map((st: { subTaskId: string; title: string; status: string }) => ({
            subTaskId: st.subTaskId,
            title: st.title,
            currentStatus: st.status,
            handlingStrategy: 'continue' as const,
          })),
          pendingCount: pendingSubTasks.length,
          pendingReschedule: 'requeue' as const,
          estimatedTimeDelta,
        },
        estimatedExecutionPlan: {
          parallelGroups: Array.from({ length: parallelGroupCount }, (_, i) =>
            pendingSubTasks.slice(i * maxConcurrency, (i + 1) * maxConcurrency).map((st: { subTaskId: string }) => st.subTaskId),
          ),
          estimatedTotalTime: pendingSubTasks.length * ESTIMATED_SECONDS_PER_PENDING_TASK,
          maxConcurrency,
        },
        warnings: runningSubTasks.length > 0
          ? [`${runningSubTasks.length}个子任务正在执行中，切换策略可能影响其执行顺序`]
          : [],
      },
      error: null,
    };
  },

  /* 获取策略变更历史 */
  [NodeIPCServerUrl.OpenClawGroupChatStrategyHistory]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    page?: number;
    pageSize?: number;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'STRATEGY_INVALID_PARAMS', message: 'STRATEGY_INVALID_PARAMS' } };
    }
    const page = data.page ?? 1;
    const pageSize = Math.min(data.pageSize ?? 20, 100);
    const result = await StrategyModel.queryHistory(data.roomId, page, pageSize);
    const records = result.list.map((r: StrategyHistorySql) => ({
      id: String(r.id),
      roomId: r.roomId,
      fromStrategyId: r.fromStrategyId ?? '',
      fromStrategyName: r.fromStrategyName ?? '',
      toStrategyId: r.toStrategyId,
      toStrategyName: r.toStrategyName,
      switchMode: r.switchMode ?? 'immediate',
      changedAt: r.changedAt ?? 0,
      changedBy: r.changedBy,
      reason: r.reason ?? '',
    }));
    return {
      success: true,
      data: {
        records,
        total: result.total,
        hasMore: page * pageSize < result.total,
      },
      error: null,
    };
  },
};
