/**
 * 任务发布与拆解类型定义
 * 参照ChatDev的chat_chain.py和CrewAI的Planning Agent设计
 * 包含任务实体、子任务、依赖关系、状态枚举等
 */

/* 任务优先级 */
export enum TaskPriority {
  /* 低优先级 */
  Low = 'low',
  /* 中优先级 */
  Medium = 'medium',
  /* 高优先级 */
  High = 'high',
  /* 紧急 */
  Urgent = 'urgent',
}

/* 任务状态 */
export enum TaskStatus {
  /* 待处理 */
  Pending = 'pending',
  /* 拆解中 */
  Decomposing = 'decomposing',
  /* 待确认拆解 */
  AwaitingConfirmation = 'awaiting_confirmation',
  /* 已分配 */
  Assigned = 'assigned',
  /* 进行中 */
  InProgress = 'in_progress',
  /* 已完成 */
  Completed = 'completed',
  /* 已失败 */
  Failed = 'failed',
  /* 已取消 */
  Cancelled = 'cancelled',
}

/* 子任务依赖关系类型 */
export enum SubTaskDependencyType {
  /* 完成-开始（前置完成后后续才能开始） */
  FinishToStart = 'finish_to_start',
  /* 开始-开始（前置开始后后续才能开始） */
  StartToStart = 'start_to_start',
}

/* 子任务依赖关系 */
export interface SubTaskDependency {
  /* 前置子任务ID */
  predecessorId: string;
  /* 后续子任务ID */
  successorId: string;
  /* 依赖类型 */
  type: SubTaskDependencyType;
}

/* 子任务实体 */
export interface SubTask {
  /* 子任务唯一ID */
  id: string;
  /* 父任务ID */
  parentTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 子任务描述 */
  description: string;
  /* 分配的Agent ID */
  assignedAgentId: string | null;
  /* 分配的角色ID */
  assignedRoleId: string | null;
  /* 子任务状态 */
  status: TaskStatus;
  /* 优先级 */
  priority: TaskPriority;
  /* 排序序号 */
  order: number;
  /* 预估耗时(ms) */
  estimatedDurationMs: number | null;
  /* 实际耗时(ms) */
  actualDurationMs: number | null;
  /* 结果摘要 */
  resultSummary: string | null;
  /* 依赖关系（从JSON解析后的结构化数据） */
  dependencies: SubTaskDependency[];
  /* 创建时间 */
  createdAt: number;
  /* 开始时间 */
  startedAt: number | null;
  /* 完成时间 */
  completedAt: number | null;
}

/* 任务实体 */
export interface Task {
  /* 任务唯一ID */
  id: string;
  /* 房间ID */
  roomId: string;
  /* 任务标题 */
  title: string;
  /* 任务描述 */
  description: string;
  /* 任务状态 */
  status: TaskStatus;
  /* 优先级 */
  priority: TaskPriority;
  /* 创建者 */
  createdBy: string;
  /* 子任务列表 */
  subTasks: SubTask[];
  /* 依赖关系 */
  dependencies: SubTaskDependency[];
  /* 协调者Agent ID */
  coordinatorAgentId: string | null;
  /* 拆解消息ID */
  decompositionMessageId: string | null;
  /* 创建时间 */
  createdAt: number;
  /* 更新时间 */
  updatedAt: number;
  /* 完成时间 */
  completedAt: number | null;
}

/* 发布任务参数 */
export interface PublishTaskParams {
  /* 房间ID */
  roomId: string;
  /* 任务描述（1-2000字符） */
  description: string;
  /* 优先级 */
  priority: TaskPriority;
  /* 附加上下文 */
  context: string | null;
}

/* 任务列表查询参数 */
export interface TaskListParams {
  /* 房间ID */
  roomId: string;
  /* 状态过滤 */
  status: TaskStatus | null;
  /* 页码 */
  page: string | number;
  /* 每页数量 */
  pageSize: string | number;
}

/* 任务详情查询参数 */
export interface TaskDetailParams {
  /* 任务ID */
  taskId: string;
}

/* 确认拆解参数 */
export interface ConfirmDecompositionParams {
  /* 任务ID */
  taskId: string;
  /* 是否确认 */
  confirmed: boolean;
  /* 调整后的子任务列表 */
  adjustedSubTasks: DecompositionResult['subTasks'] | null;
}

/* 取消任务参数 */
export interface CancelTaskParams {
  /* 任务ID */
  taskId: string;
}

/* 更新子任务状态参数 */
export interface UpdateSubTaskStatusParams {
  /* 子任务ID */
  subTaskId: string;
  /* 新状态 */
  status: TaskStatus;
  /* 结果摘要 */
  resultSummary: string | null;
}

/* 重试子任务参数 */
export interface RetrySubTaskParams {
  /* 子任务ID */
  subTaskId: string;
}

/* 任务列表响应 */
export interface TaskListResponse {
  /* 任务列表 */
  tasks: Task[];
  /* 总数 */
  total: number;
}

/* 任务API响应泛型 */
export interface TaskApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}

/* 拆解结果（Coordinator Agent返回） */
export interface DecompositionResult {
  /* 子任务列表 */
  subTasks: Array<{
    /* 子任务标题 */
    title: string;
    /* 子任务描述 */
    description: string;
    /* 建议角色ID */
    suggestedRoleId: string;
    /* 建议Agent ID */
    suggestedAgentId: string | null;
    /* 排序 */
    order: number;
    /* 优先级 */
    priority: TaskPriority;
    /* 预估耗时 */
    estimatedDurationMs: number | null;
  }>;
  /* 依赖关系 */
  dependencies: SubTaskDependency[];
  /* 拆解说明 */
  reasoning: string;
}

/* 任务优先级配置 */
export const TASK_PRIORITY_CONFIG: Record<string, { label: string; color: string; icon: string }> = {
  [TaskPriority.Low]: { label: '低', color: '#BBBDC1', icon: '⬇️' },
  [TaskPriority.Medium]: { label: '中', color: '#2c68ff', icon: '➡️' },
  [TaskPriority.High]: { label: '高', color: '#f9c047', icon: '⬆️' },
  [TaskPriority.Urgent]: { label: '紧急', color: '#ff4d4f', icon: '🔥' },
};

/* 任务状态配置 */
export const TASK_STATUS_CONFIG: Record<string, { label: string; color: string; icon: string }> = {
  [TaskStatus.Pending]: { label: '待处理', color: '#BBBDC1', icon: '⏳' },
  [TaskStatus.Decomposing]: { label: '拆解中', color: '#2c68ff', icon: '🔄' },
  [TaskStatus.AwaitingConfirmation]: { label: '待确认', color: '#f9c047', icon: '❓' },
  [TaskStatus.Assigned]: { label: '已分配', color: '#21c990', icon: '📋' },
  [TaskStatus.InProgress]: { label: '进行中', color: '#2c68ff', icon: '🏃' },
  [TaskStatus.Completed]: { label: '已完成', color: '#21c990', icon: '✅' },
  [TaskStatus.Failed]: { label: '已失败', color: '#ff4d4f', icon: '❌' },
  [TaskStatus.Cancelled]: { label: '已取消', color: '#747C92', icon: '🚫' },
};
