/**
 * 任务编排与执行类型定义
 * 参照CrewAI的Process模式和LangGraph Supervisor设计
 * 包含DAG图、编排执行、上下文注入、错误处理等类型
 */

/* 编排策略枚举 */
export type OrchestrationStrategy = 'auto' | 'sequential' | 'parallel' | 'manual';

/* 开源参考策略别名 */
export type OrchestrationStrategyAlias = 'selector' | 'roundRobin' | 'graphFlow' | 'swarm';

/* 编排策略引用 */
export type OrchestrationStrategyReference = OrchestrationStrategy | OrchestrationStrategyAlias;

/* 子任务执行状态枚举 */
export type SubTaskExecutionStatus =
  | 'pending'
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'skipped'
  | 'cancelled'
  | 'timed_out';

/* 编排整体状态 */
export type OrchestrationOverallStatus = 'idle' | 'running' | 'completed' | 'failed' | 'cancelled';

/* DAG节点 - 子任务在依赖图中的表示 */
export interface DAGNode {
  /* 子任务ID */
  subTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 负责的角色ID */
  roleId: string;
  /* 绑定的Agent ID */
  agentId: string | null;
  /* 前置依赖子任务ID列表 */
  dependencies: string[];
  /* 节点入度 */
  inDegree: number;
  /* 拓扑排序层级 */
  topologicalLevel: number;
  /* 节点状态（参照LangGraph的可变图） */
  status?: 'pending' | 'ready' | 'running' | 'completed' | 'failed';
}

/* DAG边 - 子任务间的依赖关系 */
export interface DAGEdge {
  /* 源节点ID（前置任务） */
  from: string;
  /* 目标节点ID（后续任务） */
  to: string;
  /* 依赖类型 */
  dependencyType: 'hard' | 'soft';
  /* 是否被移除（循环检测时） */
  isRemoved: boolean;
}

/* DAG图 */
export interface DAGGraph {
  /* 所有节点 */
  nodes: Map<string, DAGNode>;
  /* 所有边 */
  edges: DAGEdge[];
  /* 拓扑排序结果 */
  topologicalOrder: string[];
  /* 并行分组 */
  parallelGroups: string[][];
  /* 是否存在循环依赖 */
  hasCycle: boolean;
}

/* DAG图快照（序列化友好） */
export interface DAGGraphSnapshot {
  /* 节点列表 */
  nodes: Array<{
    /* 子任务ID */
    subTaskId: string;
    /* 子任务标题 */
    title: string;
    /* 负责的角色ID */
    roleId: string;
    /* 前置依赖子任务ID列表 */
    dependencies: string[];
    /* 拓扑排序层级 */
    topologicalLevel: number;
  }>;
  /* 拓扑排序结果 */
  topologicalOrder: string[];
  /* 并行分组 */
  parallelGroups: string[][];
  /* 是否存在循环依赖 */
  hasCycle: boolean;
}

/* 子任务执行记录 */
export interface SubTaskExecution {
  /* 子任务ID */
  subTaskId: string;
  /* 当前状态 */
  status: SubTaskExecutionStatus;
  /* 执行开始时间(ms) */
  startedAt: number | null;
  /* 执行完成时间(ms) */
  completedAt: number | null;
  /* 执行耗时(ms) */
  durationMs: number | null;
  /* 执行结果摘要 */
  resultSummary: string | null;
  /* 错误信息 */
  errorMessage: string | null;
  /* 重试次数 */
  retryCount: number;
  /* 最大重试次数 */
  maxRetries: number;
}

/* 编排执行记录 */
export interface OrchestrationExecution {
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 当前编排策略 */
  strategy: OrchestrationStrategy;
  /* 整体状态 */
  overallStatus: OrchestrationOverallStatus;
  /* 子任务执行记录映射 */
  executions: Record<string, SubTaskExecution>;
  /* 当前并发执行数 */
  currentConcurrency: number;
  /* 最大并发数 */
  maxConcurrency: number;
  /* 执行开始时间 */
  startedAt: number | null;
  /* 执行完成时间 */
  completedAt: number | null;
}

/* 编排快照 */
export interface OrchestrationSnapshot {
  /* 快照ID */
  id: string;
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 状态版本 */
  revision: number;
  /* 编排执行记录 */
  execution: OrchestrationExecution;
  /* DAG图快照 */
  dag: DAGGraphSnapshot | null;
  /* 等待执行队列 */
  pendingQueue: string[];
  /* 正在运行的子任务 */
  runningSubTasks: string[];
  /* 待处理错误 */
  pendingErrors: Record<string, PendingErrorInfo>;
  /* 可恢复节点ID */
  resumeFromNodeId: string | null;
  /* 最后错误信息 */
  lastError: string | null;
  /* 创建时间 */
  createdAt: number;
  /* 更新时间 */
  updatedAt: number;
}

/* 人工决策动作 */
export type HumanDecisionAction = 'retry' | 'skip' | 'cancel' | 'revise' | 'continue';

/* 人工决策点 */
export interface HumanDecisionPoint {
  /* 决策点ID */
  id: string;
  /* 房间ID */
  roomId: string;
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string | null;
  /* 决策原因 */
  reason: string;
  /* 可用动作 */
  availableActions: HumanDecisionAction[];
  /* 是否已经应用 */
  appliedAt: number | null;
  /* 操作者 */
  operator: string | null;
  /* 创建时间 */
  createdAt: number;
}

/* 前序Agent输出 */
export interface PrecedingOutput {
  /* 源子任务ID */
  sourceSubTaskId: string;
  /* 源角色名称 */
  sourceRoleName: string;
  /* 输出摘要 */
  summary: string;
  /* 是否为直接依赖 */
  isDirectDependency: boolean;
  /* Token数量 */
  tokenCount: number;
}

/* 错误信息 */
export interface PendingErrorInfo {
  /* 错误消息 */
  message: string;
  /* 错误类型 */
  type: 'timeout' | 'agent_unavailable' | 'execution_error' | 'injection_failed';
  /* 可用操作 */
  availableActions: Array<'retry' | 'skip' | 'cancel'>;
  /* 自动重试剩余次数 */
  remainingRetries: number;
}

/* 编排启动请求参数 */
export interface OrchestrationStartRequest {
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 编排策略 */
  strategy: OrchestrationStrategy;
  /* 最大并发数 */
  maxConcurrency?: number;
}

/* 编排启动结果 */
export interface OrchestrationStartResult {
  /* 是否成功 */
  success: boolean;
  /* 编排执行记录 */
  execution: OrchestrationExecution;
  /* DAG图快照 */
  dag: DAGGraphSnapshot;
  /* 错误信息 */
  error?: string;
}

/* 编排状态查询结果 */
export interface OrchestrationStatusResult {
  /* 编排执行记录 */
  execution: OrchestrationExecution;
  /* DAG图快照 */
  dag: DAGGraphSnapshot | null;
  /* 等待执行的子任务队列 */
  pendingQueue: string[];
  /* 正在执行的子任务ID列表 */
  runningSubTasks: string[];
  /* 待用户决策的错误 */
  pendingErrors: Record<string, PendingErrorInfo>;
}

/* 子任务重试请求参数 */
export interface OrchestrationRetryRequest {
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string;
  /* 房间ID */
  roomId: string;
}

/* 子任务跳过请求参数 */
export interface OrchestrationSkipRequest {
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string;
}

/* 编排取消请求参数 */
export interface OrchestrationCancelRequest {
  /* 任务ID */
  taskId: string;
}

/* 手动触发请求参数 */
export interface OrchestrationManualTriggerRequest {
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string;
  /* 房间ID */
  roomId: string;
}

/* 上下文注入请求参数 */
export interface ContextInjectionRequest {
  /* 目标子任务ID */
  targetSubTaskId: string;
  /* 目标Agent ID */
  targetAgentId: string;
  /* 任务描述 */
  taskDescription: string;
  /* 子任务描述 */
  subTaskDescription: string;
  /* 前序输出列表 */
  precedingOutputs: PrecedingOutput[];
  /* Token预算 */
  tokenBudget: number;
  /* 会话Key */
  sessionKey: string;
}

/* 裁剪后的输出条目 */
export interface PrunedOutputItem {
  /* 源子任务ID */
  sourceSubTaskId: string;
  /* 源角色名称 */
  sourceRoleName: string;
  /* 输出摘要 */
  summary: string;
  /* 是否为直接依赖 */
  isDirectDependency: boolean;
  /* Token数量 */
  tokenCount: number;
}

/* 上下文注入结果 */
export interface OrchestrationInjectContextResult {
  /* 是否成功 */
  success: boolean;
  /* 已使用的Token数 */
  usedTokens: number;
  /* 按预算裁剪后的输出列表 */
  prunedOutputs: PrunedOutputItem[];
}

/* 编排API响应泛型 */
export interface OrchestrationApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}

/* ====== 动态重编排相关类型 ====== */

/* 重编排新子任务定义 */
export interface ReplanNewSubTask {
  /* 子任务ID */
  id: string;
  /* 子任务标题 */
  title: string;
  /* 子任务描述 */
  description: string;
  /* 分配的Agent标识 */
  assignedAgent: string;
  /* 前置依赖子任务ID列表 */
  dependencies: string[];
  /* 排序序号 */
  order: number;
}

/* 重编排请求参数 */
export interface OrchestrationReplanRequest {
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 重编排原因 */
  replanReason: string;
  /* 新子任务列表 */
  newSubTasks: ReplanNewSubTask[];
}

/* 重编排结果 */
export interface OrchestrationReplanResult {
  /* 是否成功 */
  success: boolean;
  /* 新增的子任务ID列表 */
  addedSubTaskIds: string[];
  /* 跳过的子任务ID列表 */
  skippedSubTaskIds: string[];
  /* 重建后的DAG图快照 */
  dag: DAGGraphSnapshot;
}

/* 移除节点请求参数 */
export interface OrchestrationRemoveNodeRequest {
  /* 任务ID */
  taskId: string;
  /* 要移除的子任务ID */
  subTaskId: string;
  /* 是否解锁下游节点 */
  unlockDownstream: boolean;
}

/* 移除节点结果 */
export interface OrchestrationRemoveNodeResult {
  /* 是否成功 */
  success: boolean;
  /* 被移除的子任务ID */
  removedSubTaskId: string;
  /* 解锁的下游子任务ID列表 */
  unlockedSubTaskIds: string[];
  /* 重建后的DAG图快照 */
  dag: DAGGraphSnapshot;
}

/* 添加依赖请求参数 */
export interface OrchestrationAddDependencyRequest {
  /* 任务ID */
  taskId: string;
  /* 前置子任务ID */
  fromSubTaskId: string;
  /* 后续子任务ID */
  toSubTaskId: string;
}

/* 添加/移除依赖结果 */
export interface OrchestrationDependencyResult {
  /* 是否成功 */
  success: boolean;
  /* 前置子任务ID */
  fromSubTaskId: string;
  /* 后续子任务ID */
  toSubTaskId: string;
  /* 重建后的DAG图快照 */
  dag: DAGGraphSnapshot;
}

/* 移除依赖请求参数 */
export interface OrchestrationRemoveDependencyRequest {
  /* 任务ID */
  taskId: string;
  /* 前置子任务ID */
  fromSubTaskId: string;
  /* 后续子任务ID */
  toSubTaskId: string;
}

/* 滑动窗口上下文选择请求参数 */
export interface OrchestrationContextBySlidingWindowRequest {
  /* 任务ID */
  taskId: string;
  /* 窗口大小 */
  windowSize: number;
}

/* 上下文选择条目 */
export interface ContextSelectionItem {
  /* 子任务ID */
  subTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 结果摘要 */
  resultSummary: string;
  /* 完成时间 */
  completedAt: number | null;
}

/* Token预算上下文选择条目 */
export interface ContextTokenBudgetItem extends ContextSelectionItem {
  /* Token数量 */
  tokenCount: number;
  /* 是否为直接依赖 */
  isDirectDependency: boolean;
}

/* 摘要上下文选择条目 */
export interface ContextSummaryItem extends ContextSelectionItem {
  /* 是否已截断 */
  truncated: boolean;
}

/* 滑动窗口上下文选择结果 */
export interface OrchestrationContextBySlidingWindowResult {
  /* 是否成功 */
  success: boolean;
  /* 选中的上下文条目 */
  selected: ContextSelectionItem[];
  /* 实际窗口大小 */
  windowSize: number;
}

/* Token预算上下文选择请求参数 */
export interface OrchestrationContextByTokenBudgetRequest {
  /* 任务ID */
  taskId: string;
  /* 最大Token数 */
  maxTokens: number;
  /* 直接依赖的子任务ID列表 */
  directDepIds: string[];
}

/* Token预算上下文选择结果 */
export interface OrchestrationContextByTokenBudgetResult {
  /* 是否成功 */
  success: boolean;
  /* 选中的上下文条目 */
  selected: ContextTokenBudgetItem[];
  /* 已使用的Token数 */
  usedTokens: number;
  /* 最大Token预算 */
  maxTokens: number;
}

/* 摘要上下文选择请求参数 */
export interface OrchestrationContextBySummaryRequest {
  /* 任务ID */
  taskId: string;
  /* 最大字符数 */
  maxChars: number;
}

/* 摘要上下文选择结果 */
export interface OrchestrationContextBySummaryResult {
  /* 是否成功 */
  success: boolean;
  /* 选中的上下文条目 */
  selected: ContextSummaryItem[];
  /* 最大字符数 */
  maxChars: number;
}

/* 委托子任务请求参数 */
export interface OrchestrationDelegateTaskRequest {
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string;
  /* 原Agent ID */
  fromAgentId: string;
  /* 目标Agent ID */
  toAgentId: string;
  /* 目标角色ID */
  toRoleId: string;
  /* 委托原因 */
  delegationReason: string;
  /* 房间ID */
  roomId: string;
}

/* 委托子任务结果 */
export interface OrchestrationDelegateTaskResult {
  /* 是否成功 */
  success: boolean;
  /* 原子任务ID */
  originalSubTaskId: string;
  /* 委托后新建的子任务ID */
  delegatedSubTaskId: string;
  /* 原Agent ID */
  fromAgentId: string;
  /* 目标Agent ID */
  toAgentId: string;
  /* 重建后的DAG图快照 */
  dag: DAGGraphSnapshot;
}

/* Agent切换请求参数 */
export interface OrchestrationHandoffRequest {
  /* 任务ID */
  taskId: string;
  /* 子任务ID */
  subTaskId: string;
  /* 原Agent ID */
  fromAgentId: string;
  /* 目标Agent ID */
  toAgentId: string;
  /* 目标角色ID */
  toRoleId: string;
  /* 切换原因 */
  handoffReason: string;
}

/* Agent切换结果 */
export interface OrchestrationHandoffResult {
  /* 是否成功 */
  success: boolean;
  /* 子任务ID */
  subTaskId: string;
  /* 原Agent ID */
  fromAgentId: string;
  /* 目标Agent ID */
  toAgentId: string;
  /* 切换原因 */
  handoffReason: string;
  /* 重建后的DAG图快照 */
  dag: DAGGraphSnapshot;
}
