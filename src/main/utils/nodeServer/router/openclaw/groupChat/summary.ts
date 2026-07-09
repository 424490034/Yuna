import { NodeIPCServerUrl } from '../../../consts/router';
import { SummaryModel } from '../../../store/groupChat/summaryModel';
import type { SummarySql } from '../../../store/groupChat/summaryModel';
import { WorkflowRecordModel } from '../../../store/groupChat/workflowRecordModel';
import type { WorkflowRecordSql } from '../../../store/groupChat/workflowRecordModel';
import { OrchestrationSnapshotModel } from '../../../store/groupChat/orchestrationSnapshotModel';
import { TaskModel } from '../../../store/groupChat/taskModel';
import { RoleModel } from '../../../store/groupChat/roleModel';
import type { LogicFuncProps } from '../../index';

/* 将SQL行转换为前端SummaryExecution格式 */
function sqlToExecution(row: SummarySql) {
  return {
    id: row.summaryId,
    taskId: row.taskId,
    roomId: row.roomId,
    phase: row.phase,
    architectRoleId: row.architectRoleId,
    pmRoleId: row.pmRoleId,
    architectAgentId: row.architectAgentId,
    pmAgentId: row.pmAgentId,
    startedAt: row.startedAt,
    architectCompletedAt: row.architectCompletedAt,
    pmCompletedAt: row.pmCompletedAt,
    failureReason: row.failureReason,
    retryCount: row.retryCount,
  };
}

/* 工作流记录节点输出 */
interface WorkflowRecordNodeOutputDTO {
  subTaskId: string;
  title: string;
  status: 'completed' | 'skipped' | 'failed';
  outputSummary: string;
  completedAt: number | null;
}

/* 工作流归档传输结构 */
interface WorkflowRecordDTO {
  id: string;
  roomId: string;
  taskId: string;
  orchestrationId: string | null;
  input: string;
  nodeOutputs: WorkflowRecordNodeOutputDTO[];
  summaryId: string | null;
  acceptanceAction: string | null;
  archivedAt: number;
}

/* 安全解析JSON */
function safeParseJson<T>(text: string | null, fallback: T): T {
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch {
    return fallback;
  }
}

/* 将SQL行转换为工作流归档记录 */
function sqlToWorkflowRecord(row: WorkflowRecordSql): WorkflowRecordDTO {
  return {
    id: row.recordId,
    roomId: row.roomId,
    taskId: row.taskId,
    orchestrationId: row.orchestrationId,
    input: row.input,
    nodeOutputs: safeParseJson<WorkflowRecordNodeOutputDTO[]>(row.nodeOutputs, []),
    summaryId: row.summaryId,
    acceptanceAction: row.acceptanceAction,
    archivedAt: row.archivedAt,
  };
}

/* 合法验收动作集合 */
const validAcceptanceActions = new Set(['accept_all', 'accept_with_modifications']);

/* 创建校验失败响应 */
function createValidationFailed(message: string) {
  return {
    success: false,
    data: null,
    error: {
      code: 'VALIDATION_FAILED',
      message,
    },
  };
}

/* 根据服务端任务数据构建节点输出 */
async function buildNodeOutputs(taskId: string): Promise<WorkflowRecordNodeOutputDTO[]> {
  const subTasks = await TaskModel.querySubTasksByParentId(taskId);
  return subTasks.list
    .filter((subTask) => ['completed', 'skipped', 'failed'].includes(subTask.status))
    .map((subTask) => ({
      subTaskId: subTask.subTaskId,
      title: subTask.title,
      status:
        subTask.status === 'skipped'
          ? 'skipped'
          : subTask.status === 'failed'
            ? 'failed'
            : 'completed',
      outputSummary: subTask.resultSummary ?? '',
      completedAt: subTask.completedAt,
    }));
}

/* 构建服务端可信工作流归档记录 */
async function buildTrustedWorkflowRecord(record: WorkflowRecordDTO) {
  if (!validAcceptanceActions.has(record.acceptanceAction ?? '')) {
    return { error: createValidationFailed('验收动作无效'), record: null };
  }
  const task = await TaskModel.queryTaskById(record.taskId);
  if (!task) return { error: createValidationFailed('任务不存在'), record: null };
  if (task.roomId !== record.roomId) return { error: createValidationFailed('任务房间不匹配'), record: null };
  if (record.summaryId) {
    const summary = await SummaryModel.queryBySummaryId(record.summaryId);
    if (!summary) return { error: createValidationFailed('汇总记录不存在'), record: null };
    if (summary.taskId !== record.taskId || summary.roomId !== record.roomId) {
      return { error: createValidationFailed('汇总记录与任务不匹配'), record: null };
    }
  }
  let orchestrationId = record.orchestrationId;
  if (orchestrationId) {
    const snapshot = await OrchestrationSnapshotModel.queryBySnapshotId(orchestrationId);
    if (!snapshot) return { error: createValidationFailed('编排快照不存在'), record: null };
    if (snapshot.taskId !== record.taskId || snapshot.roomId !== record.roomId) {
      return { error: createValidationFailed('编排快照与任务不匹配'), record: null };
    }
  } else {
    const latestSnapshot = await OrchestrationSnapshotModel.queryLatestByTaskId(record.taskId);
    orchestrationId = latestSnapshot?.snapshotId ?? null;
  }
  const now = Date.now();
  const trustedRecord: WorkflowRecordDTO = {
    id: record.id || `workflow_record_${record.taskId}_${now}`,
    roomId: task.roomId,
    taskId: task.taskId,
    orchestrationId,
    input: task.description,
    nodeOutputs: await buildNodeOutputs(record.taskId),
    summaryId: record.summaryId,
    acceptanceAction: record.acceptanceAction,
    archivedAt: record.archivedAt || now,
  };
  return { error: null, record: trustedRecord };
}

/* 汇总路由处理 */
export const groupChatSummaryRoutes = {
  /* 触发汇总流程 */
  [NodeIPCServerUrl.OpenClawGroupChatSummaryTrigger]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 查询任务 */
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'SUMMARY_TASK_NOT_FOUND', message: 'SUMMARY_TASK_NOT_FOUND' } };
    }
    /* 检查是否已有进行中的汇总 */
    const existing = await SummaryModel.queryByTaskId(data.taskId);
    if (existing && ['architect_merging', 'pm_generating'].includes(existing.phase)) {
      return { success: false, data: null, error: { code: 'SUMMARY_ALREADY_RUNNING', message: 'SUMMARY_ALREADY_RUNNING' } };
    }
    /* 查询架构师和产品经理角色 */
    const architectRole = await RoleModel.queryRoleByType(data.roomId, 'architect');
    const pmRole = await RoleModel.queryRoleByType(data.roomId, 'product_manager');
    /* 查询角色绑定的Agent */
    let architectAgentId: string | null = null;
    let pmAgentId: string | null = null;
    if (architectRole) {
      const architectBinding = await RoleModel.queryBindingByRoleId(architectRole.roleId);
      architectAgentId = architectBinding?.agentId ?? null;
    }
    if (pmRole) {
      const pmBinding = await RoleModel.queryBindingByRoleId(pmRole.roleId);
      pmAgentId = pmBinding?.agentId ?? null;
    }
    /* 确定初始阶段 */
    let phase = 'idle';
    if (architectRole) {
      phase = 'architect_merging';
    } else if (pmRole) {
      phase = 'pm_generating';
    }
    /* 创建汇总记录 */
    const summaryId = `summary_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    await SummaryModel.createSummary({
      summaryId,
      taskId: data.taskId,
      roomId: data.roomId,
      phase,
      architectRoleId: architectRole?.roleId ?? null,
      pmRoleId: pmRole?.roleId ?? null,
      architectAgentId,
      pmAgentId,
      startedAt: now,
      architectCompletedAt: null,
      pmCompletedAt: null,
      failureReason: null,
      retryCount: 0,
      createTime: now,
      updateTime: now,
    });
    const saved = await SummaryModel.queryBySummaryId(summaryId);
    if (!saved) {
      return { success: false, data: null, error: { code: 'SUMMARY_CREATE_FAILED', message: 'SUMMARY_CREATE_FAILED' } };
    }
    return {
      success: true,
      data: { success: true, summaryExecution: sqlToExecution(saved) },
      error: null,
    };
  },

  /* 启动架构师技术汇总 */
  [NodeIPCServerUrl.OpenClawGroupChatSummaryArchitectStart]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    architectAgentId: string;
    roomId: string;
    sessionKey: string;
    subTaskOutputs: Array<{
      subTaskId: string;
      title: string;
      roleName: string;
      status: string;
      outputSummary: string;
      keyPoints: string[];
      durationMs: number | null;
    }>;
    taskDescription: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.architectAgentId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const summary = await SummaryModel.queryByTaskId(data.taskId);
    if (!summary) {
      return { success: false, data: null, error: { code: 'SUMMARY_NOT_FOUND', message: '汇总不存在' } };
    }
    await SummaryModel.updatePhase(summary.summaryId, 'architect_merging');
    return { success: true, data: { success: true }, error: null };
  },

  /* 启动产品经理报告生成 */
  [NodeIPCServerUrl.OpenClawGroupChatSummaryPmStart]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    pmAgentId: string;
    roomId: string;
    sessionKey: string;
    taskDescription: string;
    /* 架构师技术汇总结果（对齐前端PmStartRequest.architectSummary: ArchitectSummary） */
    architectSummary: {
      /* 汇总ID */
      summaryId: string;
      /* 任务概述 */
      taskOverview: string;
      /* 各角色产出分析 */
      outputAnalysis: Array<{
        /* 子任务ID */
        subTaskId: string;
        /* 子任务标题 */
        title: string;
        /* 负责角色名称 */
        roleName: string;
        /* 执行状态 */
        status: string;
        /* 产出摘要文本 */
        outputSummary: string;
        /* 关键产出点列表 */
        keyPoints: string[];
        /* 执行耗时(ms) */
        durationMs: number | null;
      }>;
      /* 一致性评估 */
      consistencyAssessment: string;
      /* 冲突点列表 */
      conflicts: string[];
      /* 技术整合方案 */
      integrationPlan: string;
      /* 完整汇总文本 */
      fullText: string;
    };
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.pmAgentId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const summary = await SummaryModel.queryByTaskId(data.taskId);
    if (!summary) {
      return { success: false, data: null, error: { code: 'SUMMARY_NOT_FOUND', message: '汇总不存在' } };
    }
    /* architectSummary已为必填参数，直接保存到汇总记录中 */
    const extraUpdate: Record<string, unknown> = {
      architectCompletedAt: Date.now(),
      architectSummary: JSON.stringify(data.architectSummary),
    };
    await SummaryModel.updatePhase(summary.summaryId, 'pm_generating', extraUpdate);
    return { success: true, data: { success: true }, error: null };
  },

  /* 采纳交付结果 */
  [NodeIPCServerUrl.OpenClawGroupChatSummaryAccept]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    action: string;
    modifications: string | null;
    revisionFeedback: string | null;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.action) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const validActions = ['accept_all', 'accept_with_modifications', 'request_revision'];
    if (!validActions.includes(data.action)) {
      return { success: false, data: null, error: { code: 'SUMMARY_INVALID_ACTION', message: 'SUMMARY_INVALID_ACTION' } };
    }
    const summary = await SummaryModel.queryByTaskId(data.taskId);
    if (!summary) {
      return { success: false, data: null, error: { code: 'SUMMARY_NOT_FOUND', message: '汇总不存在' } };
    }
    if (summary.phase !== 'awaiting_acceptance') {
      return { success: false, data: null, error: { code: 'SUMMARY_NOT_AWAITING_ACCEPTANCE', message: 'SUMMARY_NOT_AWAITING_ACCEPTANCE' } };
    }
    const now = Date.now();
    if (data.action === 'request_revision') {
      await SummaryModel.updatePhase(summary.summaryId, 'revision_requested');
      return {
        success: true,
        data: { success: true, taskStatus: 'revision_requested' as const, affectedSubTaskIds: [] },
        error: null,
      };
    }
    /* 采纳全部或修改后采纳 */
    await SummaryModel.updatePhase(summary.summaryId, 'accepted', {
      pmCompletedAt: now,
    });
    await TaskModel.updateTask(data.taskId, {
      status: 'completed',
      updateTime: now,
      completedAt: now,
    });
    return {
      success: true,
      data: { success: true, taskStatus: 'completed' as const, affectedSubTaskIds: [] },
      error: null,
    };
  },

  /* 请求重新执行 */
  [NodeIPCServerUrl.OpenClawGroupChatSummaryRevision]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    feedback: string;
    affectedSubTaskIds: string[];
    revisionStrategy: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.feedback) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'SUMMARY_TASK_NOT_FOUND', message: 'SUMMARY_TASK_NOT_FOUND' } };
    }
    /* 重置受影响子任务状态 */
    const affectedIds = data.affectedSubTaskIds.length > 0
      ? data.affectedSubTaskIds
      : [];
    for (const subTaskId of affectedIds) {
      await TaskModel.updateSubTask(subTaskId, {
        status: 'pending',
        startedAt: null,
        completedAt: null,
        resultSummary: null,
      });
    }
    /* 重置任务状态 */
    await TaskModel.updateTask(data.taskId, {
      status: 'in_progress',
      updateTime: Date.now(),
      completedAt: null,
    });
    return {
      success: true,
      data: { success: true, affectedSubTaskIds: affectedIds, orchestrationId: null },
      error: null,
    };
  },

  /* 获取汇总状态 */
  [NodeIPCServerUrl.OpenClawGroupChatSummaryStatus]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const summary = await SummaryModel.queryByTaskId(data.taskId);
    if (!summary) {
      return {
        success: true,
        data: { summaryExecution: null, architectSummary: null, deliveryReport: null },
        error: null,
      };
    }
    return {
      success: true,
      data: {
        summaryExecution: sqlToExecution(summary),
        /* 尝试将architectSummary从JSON字符串解析为结构化对象，解析失败返回null */
        architectSummary: summary.architectSummary
          ? (() => { try { return JSON.parse(summary.architectSummary); } catch { return null; } })()
          : null,
        /* 尝试将deliveryReport从JSON字符串解析为结构化对象，解析失败返回null */
        deliveryReport: summary.deliveryReport
          ? (() => { try { return JSON.parse(summary.deliveryReport); } catch { return null; } })()
          : null,
      },
      error: null,
    };
  },

  /* 归档工作流记录 */
  [NodeIPCServerUrl.OpenClawGroupChatWorkflowRecordArchive]: async ({ requestBody }: LogicFuncProps<{
    record: WorkflowRecordDTO;
  }, unknown>) => {
    const data = requestBody.body;
    const record = data.record;
    if (!record?.roomId || !record.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const trustedResult = await buildTrustedWorkflowRecord(record);
    if (trustedResult.error) return trustedResult.error;
    const trustedRecord = trustedResult.record;
    if (!trustedRecord) return createValidationFailed('工作流归档生成失败');
    const now = Date.now();
    await WorkflowRecordModel.upsertRecord({
      recordId: trustedRecord.id,
      roomId: trustedRecord.roomId,
      taskId: trustedRecord.taskId,
      orchestrationId: trustedRecord.orchestrationId,
      input: trustedRecord.input,
      nodeOutputs: JSON.stringify(trustedRecord.nodeOutputs),
      summaryId: trustedRecord.summaryId,
      acceptanceAction: trustedRecord.acceptanceAction,
      archivedAt: trustedRecord.archivedAt,
      createTime: now,
      updateTime: now,
    });
    const saved = await WorkflowRecordModel.queryByRecordId(trustedRecord.id);
    return {
      success: true,
      data: saved ? sqlToWorkflowRecord(saved) : trustedRecord,
      error: null,
    };
  },

  /* 获取房间工作流归档列表 */
  [NodeIPCServerUrl.OpenClawGroupChatWorkflowRecordList]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    page?: number;
    pageSize?: number;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const result = await WorkflowRecordModel.queryByRoomId(
      data.roomId,
      data.page ?? 1,
      data.pageSize ?? 20,
    );
    return {
      success: true,
      data: {
        list: result.list.map(sqlToWorkflowRecord),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
      error: null,
    };
  },

  /* 获取任务最新工作流归档 */
  [NodeIPCServerUrl.OpenClawGroupChatWorkflowRecordLatest]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const record = await WorkflowRecordModel.queryLatestByTaskId(data.taskId);
    return {
      success: true,
      data: record ? sqlToWorkflowRecord(record) : null,
      error: null,
    };
  },
};

/**
 * 可配置汇总链Prompt构建器
 * 参照ChatDev的ChatChain.aggregate_results + agentUniverse的PEER模式
 * 支持多步骤汇总链：summarize → review → approve
 */

/* 汇总链步骤 */
interface AggregationStep {
  /* 角色ID */
  roleId: string;
  /* 步骤类型 */
  type: 'summarize' | 'review' | 'approve';
  /* Prompt模板 */
  promptTemplate: string;
}

/* 默认汇总链：架构师汇总 → 产品经理审查（参照ChatDev研讨会 + agentUniverse PEER） */
const DEFAULT_AGGREGATION_CHAIN: AggregationStep[] = [
  {
    roleId: 'architect',
    type: 'summarize',
    promptTemplate: `请汇总以下各Agent的工作结果，生成技术摘要：

## 原始任务
{originalTask}

## 各Agent输出
{agentOutputs}

请生成技术摘要，包含：
1. 技术方案概述
2. 各模块实现要点
3. 技术风险评估`,
  },
  {
    roleId: 'product_manager',
    type: 'review',
    promptTemplate: `请审查以下技术摘要，生成面向用户的最终报告：

## 技术摘要
{previousOutput}

请生成最终报告，包含：
1. 任务概述
2. 各角色产出摘要
3. 最终结论和建议
4. 遗留问题和后续计划`,
  },
];

/**
 * 构建汇总链Prompt
 * 参照ChatDev的研讨会 + agentUniverse的PEER模式
 * @param step 汇总链步骤
 * @param originalTask 原始任务描述
 * @param agentOutputs 各Agent输出
 * @param previousOutput 上一步输出
 * @returns 构建后的Prompt
 */
export function buildAggregationPrompt(
  step: AggregationStep,
  originalTask: string,
  agentOutputs: string,
  previousOutput: string,
): string {
  return step.promptTemplate
    .replace('{originalTask}', originalTask)
    .replace('{agentOutputs}', agentOutputs)
    .replace('{previousOutput}', previousOutput);
}

/**
 * 获取默认汇总链配置
 * @returns 默认汇总链步骤列表
 */
export function getDefaultAggregationChain(): AggregationStep[] {
  return DEFAULT_AGGREGATION_CHAIN;
}

/**
 * 构建PEER模式汇总链
 * 参照agentUniverse的Plan→Execute→Express→Review
 * @param plannerRoleId 规划者角色ID
 * @param executorRoleId 执行者角色ID
 * @param expresserRoleId 表达者角色ID
 * @param reviewerRoleId 审查者角色ID
 * @returns PEER模式汇总链步骤列表
 */
export function buildPEERAggregationChain(
  plannerRoleId: string,
  executorRoleId: string,
  expresserRoleId: string,
  reviewerRoleId: string,
): AggregationStep[] {
  return [
    {
      roleId: plannerRoleId,
      type: 'summarize',
      promptTemplate: `请规划以下任务的汇总方案：

## 原始任务
{originalTask}

## 各Agent输出
{agentOutputs}

请制定汇总计划，明确需要提取的关键信息和汇总结构。`,
    },
    {
      roleId: executorRoleId,
      type: 'summarize',
      promptTemplate: `请按以下规划执行汇总：

## 汇总规划
{previousOutput}

## 各Agent输出
{agentOutputs}

请按规划提取关键信息并生成技术摘要。`,
    },
    {
      roleId: expresserRoleId,
      type: 'review',
      promptTemplate: `请将以下技术摘要整理为面向用户的最终报告：

## 技术摘要
{previousOutput}

请生成最终报告，包含：任务概述、产出摘要、结论建议、遗留问题。`,
    },
    {
      roleId: reviewerRoleId,
      type: 'approve',
      promptTemplate: `请审查以下最终报告的完整性和准确性：

## 最终报告
{previousOutput}

如果审查通过，请输出"审查通过"。
如果需要修改，请指出具体修改建议。`,
    },
  ];
}
