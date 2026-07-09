/**
 * 结果汇总与交付类型定义
 * 参照ChatDev 2.0的角色研讨会和CrewAI的Task.context设计
 * 包含汇总执行、架构师汇总、交付报告、验收操作等类型
 */

/* 汇总阶段枚举 */
export type SummaryPhase =
  | 'idle'
  | 'waiting_trigger'
  | 'architect_merging'
  | 'pm_generating'
  | 'awaiting_acceptance'
  | 'accepted'
  | 'revision_requested'
  | 'failed';

/* 验收操作类型 */
export type AcceptanceAction = 'accept_all' | 'accept_with_modifications' | 'request_revision';

/* 重新执行策略 */
export type RevisionStrategy = 'affected_only' | 'all_downstream' | 'all';

/* 子任务产出摘要 */
export interface SubTaskOutputSummary {
  /* 子任务ID */
  subTaskId: string;
  /* 子任务标题 */
  title: string;
  /* 负责角色名称 */
  roleName: string;
  /* 执行状态 */
  status: 'completed' | 'skipped' | 'failed';
  /* 产出摘要文本 */
  outputSummary: string;
  /* 关键产出点列表 */
  keyPoints: string[];
  /* 执行耗时(ms) */
  durationMs: number | null;
}

/* 汇总执行记录 */
export interface SummaryExecution {
  /* 汇总ID */
  id: string;
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
  /* 当前阶段 */
  phase: SummaryPhase;
  /* 架构师角色ID */
  architectRoleId: string | null;
  /* 产品经理角色ID */
  pmRoleId: string | null;
  /* 架构师Agent ID */
  architectAgentId: string | null;
  /* 产品经理Agent ID */
  pmAgentId: string | null;
  /* 汇总开始时间 */
  startedAt: number | null;
  /* 架构师汇总完成时间 */
  architectCompletedAt: number | null;
  /* 产品经理报告完成时间 */
  pmCompletedAt: number | null;
  /* 汇总失败原因 */
  failureReason: string | null;
  /* 重试次数 */
  retryCount: number;
}

/* 架构师技术汇总 */
export interface ArchitectSummary {
  /* 汇总ID */
  summaryId: string;
  /* 任务概述 */
  taskOverview: string;
  /* 各角色产出分析 */
  outputAnalysis: SubTaskOutputSummary[];
  /* 一致性评估 */
  consistencyAssessment: string;
  /* 冲突点列表 */
  conflicts: string[];
  /* 技术整合方案 */
  integrationPlan: string;
  /* 完整汇总文本 */
  fullText: string;
}

/* 最终交付报告 */
export interface DeliveryReport {
  /* 报告ID */
  reportId: string;
  /* 任务概述 */
  taskOverview: string;
  /* 执行过程摘要 */
  executionSummary: string;
  /* 各角色产出摘要 */
  roleOutputs: SubTaskOutputSummary[];
  /* 最终交付物描述 */
  deliverables: string;
  /* 注意事项 */
  notes: string[];
  /* 完整报告文本 */
  fullText: string;
}

/* 验收记录 */
export interface AcceptanceRecord {
  /* 记录ID */
  id: string;
  /* 任务ID */
  taskId: string;
  /* 操作类型 */
  action: AcceptanceAction;
  /* 用户修改内容 */
  modifications: string | null;
  /* 修改意见 */
  revisionFeedback: string | null;
  /* 受影响的子任务ID列表 */
  affectedSubTaskIds: string[];
  /* 操作时间 */
  timestamp: number;
}

/* 工作流记录节点输出 */
export interface WorkflowRecordNodeOutput {
  /* 子任务ID */
  subTaskId: string;
  /* 节点标题 */
  title: string;
  /* 节点状态 */
  status: 'completed' | 'skipped' | 'failed';
  /* 输出摘要 */
  outputSummary: string;
  /* 完成时间 */
  completedAt: number | null;
}

/* 工作流执行归档记录 */
export interface WorkflowRecord {
  /* 记录ID */
  id: string;
  /* 房间ID */
  roomId: string;
  /* 任务ID */
  taskId: string;
  /* 编排ID */
  orchestrationId: string | null;
  /* 输入描述 */
  input: string;
  /* 节点输出列表 */
  nodeOutputs: WorkflowRecordNodeOutput[];
  /* 汇总ID */
  summaryId: string | null;
  /* 验收动作 */
  acceptanceAction: AcceptanceAction | null;
  /* 归档时间 */
  archivedAt: number;
}

/* 汇总触发请求参数 */
export interface SummaryTriggerRequest {
  /* 任务ID */
  taskId: string;
  /* 房间ID */
  roomId: string;
}

/* 汇总触发结果 */
export interface SummaryTriggerResult {
  /* 是否成功 */
  success: boolean;
  /* 汇总执行记录 */
  summaryExecution: SummaryExecution;
  /* 错误信息 */
  error?: string;
}

/* 架构师汇总启动请求参数 */
export interface ArchitectStartRequest {
  /* 任务ID */
  taskId: string;
  /* 架构师Agent ID */
  architectAgentId: string;
  /* 房间ID */
  roomId: string;
  /* 会话Key */
  sessionKey: string;
  /* 子任务产出摘要列表 */
  subTaskOutputs: SubTaskOutputSummary[];
  /* 任务描述 */
  taskDescription: string;
}

/* 产品经理报告启动请求参数 */
export interface PmStartRequest {
  /* 任务ID */
  taskId: string;
  /* 产品经理Agent ID */
  pmAgentId: string;
  /* 房间ID */
  roomId: string;
  /* 会话Key */
  sessionKey: string;
  /* 架构师技术汇总结果 */
  architectSummary: ArchitectSummary;
  /* 原始任务描述 */
  taskDescription: string;
}

/* 验收操作请求参数 */
export interface AcceptanceRequest {
  /* 任务ID */
  taskId: string;
  /* 操作类型 */
  action: AcceptanceAction;
  /* 用户修改内容 */
  modifications: string | null;
  /* 修改意见 */
  revisionFeedback: string | null;
  /* 房间ID */
  roomId: string;
}

/* 验收操作结果 */
export interface AcceptanceResult {
  /* 是否成功 */
  success: boolean;
  /* 任务最终状态 */
  taskStatus: 'completed' | 'revision_requested';
  /* 受影响的子任务ID列表 */
  affectedSubTaskIds: string[];
  /* 错误信息 */
  error?: string;
}

/* 重新执行请求参数 */
export interface RevisionRequest {
  /* 任务ID */
  taskId: string;
  /* 用户修改意见 */
  feedback: string;
  /* 受影响的子任务ID列表 */
  affectedSubTaskIds: string[];
  /* 重新执行策略 */
  revisionStrategy: RevisionStrategy;
  /* 房间ID */
  roomId: string;
}

/* 重新执行结果 */
export interface RevisionResult {
  /* 是否成功 */
  success: boolean;
  /* 实际受影响的子任务ID列表 */
  affectedSubTaskIds: string[];
  /* 重新执行的编排ID */
  orchestrationId: string | null;
  /* 错误信息 */
  error?: string;
}

/* 汇总状态查询结果 */
export interface SummaryStatusResult {
  /* 汇总执行记录 */
  summaryExecution: SummaryExecution | null;
  /* 架构师技术汇总结果 */
  architectSummary: ArchitectSummary | null;
  /* 最终交付报告 */
  deliveryReport: DeliveryReport | null;
}

/* 汇总API响应泛型 */
export interface SummaryApiResponse<T> {
  /* 是否成功 */
  success: boolean;
  /* 响应数据 */
  data: T | null;
  /* 错误信息（统一对象格式） */
  error: { code: string; message: string } | null;
}
