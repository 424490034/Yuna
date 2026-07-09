import { NodeIPCServerUrl } from '../../../consts/router';
import { TaskModel } from '../../../store/groupChat/taskModel';
import type { SubTaskSql } from '../../../store/groupChat/taskModel';
import { OrchestrationSnapshotModel } from '../../../store/groupChat/orchestrationSnapshotModel';
import type { OrchestrationSnapshotSql } from '../../../store/groupChat/orchestrationSnapshotModel';
import type { LogicFuncProps } from '../../index';

/**
 * 精确计算文本的Token数量
 * 使用gpt-tokenizer的BPE词表（o200k_base编码），替代字符级估算
 * 主进程使用CJS路径引入gpt-tokenizer
 * @param text 待计算文本
 * @returns Token数量
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const gptTokenizer = require('gpt-tokenizer/cjs');
function estimateTokens(text: string): number {
  if (!text) return 0;
  try {
    return gptTokenizer.encode(text).length;
  } catch {
    const chineseChars = (text.match(/[\u4e00-\u9fff]/g) ?? []).length;
    const cjkPunct = (text.match(/[\u3000-\u303f\uff00-\uffef]/g) ?? []).length;
    const otherChars = text.length - chineseChars - cjkPunct;
    return Math.ceil(chineseChars * 2 + cjkPunct * 1.5 + otherChars / 4);
  }
}

/* 上下文选择参数常量 */
const CONTEXT_WINDOW_SIZE_DEFAULT = 5;
const CONTEXT_WINDOW_SIZE_MAX = 20;
const CONTEXT_TOKEN_BUDGET_MIN = 500;
const CONTEXT_TOKEN_BUDGET_DEFAULT = 4000;
const CONTEXT_TOKEN_BUDGET_MAX = 32000;
const CONTEXT_SUMMARY_CHARS_MIN = 200;
const CONTEXT_SUMMARY_CHARS_DEFAULT = 1000;
const CONTEXT_SUMMARY_CHARS_MAX = 10000;

/* 编排策略类型 */
type OrchestrationStrategy = 'auto' | 'sequential' | 'parallel' | 'manual';

/* 子任务执行状态 */
type SubTaskExecutionStatus =
  | 'pending' | 'queued' | 'running' | 'completed'
  | 'failed' | 'skipped' | 'cancelled' | 'timed_out';

/* 子任务执行记录 */
interface SubTaskExecution {
  subTaskId: string;
  status: SubTaskExecutionStatus;
  startedAt: number | null;
  completedAt: number | null;
  durationMs: number | null;
  resultSummary: string | null;
  errorMessage: string | null;
  retryCount: number;
  maxRetries: number;
}

/* DAG图快照 */
interface DAGGraphSnapshot {
  nodes: Array<{
    subTaskId: string;
    title: string;
    roleId: string;
    dependencies: string[];
    topologicalLevel: number;
  }>;
  topologicalOrder: string[];
  parallelGroups: string[][];
  hasCycle: boolean;
}

/* 待处理错误信息 */
interface PendingErrorInfo {
  message: string;
  type: 'timeout' | 'agent_unavailable' | 'execution_error' | 'injection_failed';
  availableActions: Array<'retry' | 'skip' | 'cancel'>;
  remainingRetries: number;
}

/* 编排执行记录 */
interface OrchestrationExecution {
  taskId: string;
  roomId: string;
  strategy: OrchestrationStrategy;
  overallStatus: 'idle' | 'running' | 'completed' | 'failed' | 'cancelled';
  executions: Record<string, SubTaskExecution>;
  currentConcurrency: number;
  maxConcurrency: number;
  startedAt: number | null;
  completedAt: number | null;
}

/* 编排快照传输结构 */
interface OrchestrationSnapshotDTO {
  id: string;
  taskId: string;
  roomId: string;
  revision: number;
  execution: OrchestrationExecution;
  dag: DAGGraphSnapshot | null;
  pendingQueue: string[];
  runningSubTasks: string[];
  pendingErrors: Record<string, PendingErrorInfo>;
  resumeFromNodeId: string | null;
  lastError: string | null;
  createdAt: number;
  updatedAt: number;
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

/* 将SQL行转换为编排快照 */
function sqlToSnapshot(row: OrchestrationSnapshotSql): OrchestrationSnapshotDTO {
  return {
    id: row.snapshotId,
    taskId: row.taskId,
    roomId: row.roomId,
    revision: row.revision,
    execution: safeParseJson<OrchestrationExecution>(row.execution, {
      taskId: row.taskId,
      roomId: row.roomId,
      strategy: 'auto',
      overallStatus: 'idle',
      executions: {},
      currentConcurrency: 0,
      maxConcurrency: 3,
      startedAt: null,
      completedAt: null,
    }),
    dag: safeParseJson<DAGGraphSnapshot | null>(row.dag, null),
    pendingQueue: safeParseJson<string[]>(row.pendingQueue, []),
    runningSubTasks: safeParseJson<string[]>(row.runningSubTasks, []),
    pendingErrors: safeParseJson<Record<string, PendingErrorInfo>>(row.pendingErrors, {}),
    resumeFromNodeId: row.resumeFromNodeId,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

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

/* 获取子任务ID集合 */
function getSubTaskIdSet(subTasks: SubTaskSql[]): Set<string> {
  return new Set(subTasks.map((subTask) => subTask.subTaskId));
}

/* 校验子任务ID列表 */
function validateSubTaskIds(ids: string[], validIds: Set<string>): boolean {
  return ids.every((id) => validIds.has(id));
}

/* 校验编排快照与任务一致性 */
async function validateSnapshotConsistency(snapshot: OrchestrationSnapshotDTO) {
  const task = await TaskModel.queryTaskById(snapshot.taskId);
  if (!task) return createValidationFailed('任务不存在');
  if (task.roomId !== snapshot.roomId) return createValidationFailed('任务房间不匹配');
  if (snapshot.execution.taskId !== snapshot.taskId) return createValidationFailed('快照执行任务不匹配');
  if (snapshot.execution.roomId !== snapshot.roomId) return createValidationFailed('快照执行房间不匹配');
  const subTasks = await TaskModel.querySubTasksByParentId(snapshot.taskId);
  const validSubTaskIds = getSubTaskIdSet(subTasks.list);
  const executionIds = Object.keys(snapshot.execution.executions);
  const dagNodeIds = snapshot.dag?.nodes.map((node) => node.subTaskId) ?? [];
  if (!validateSubTaskIds(executionIds, validSubTaskIds)) return createValidationFailed('快照执行子任务无效');
  if (!validateSubTaskIds(snapshot.pendingQueue, validSubTaskIds)) return createValidationFailed('等待队列子任务无效');
  if (!validateSubTaskIds(snapshot.runningSubTasks, validSubTaskIds)) return createValidationFailed('运行队列子任务无效');
  if (!validateSubTaskIds(dagNodeIds, validSubTaskIds)) return createValidationFailed('DAG节点子任务无效');
  const latest = await OrchestrationSnapshotModel.queryLatestByTaskId(snapshot.taskId);
  if (latest && snapshot.revision <= latest.revision && latest.snapshotId !== snapshot.id) {
    snapshot.revision = latest.revision + 1;
  }
  return null;
}

/* 从快照构建可恢复状态 */
function buildRestoreState(snapshot: OrchestrationSnapshotDTO | null) {
  if (!snapshot) return null;
  return {
    snapshot,
    execution: snapshot.execution,
    dag: snapshot.dag,
    pendingQueue: snapshot.pendingQueue,
    runningSubTasks: snapshot.runningSubTasks,
    pendingErrors: snapshot.pendingErrors,
    resumeFromNodeId: snapshot.resumeFromNodeId,
    readonly: snapshot.execution.overallStatus === 'running',
  };
}

/* 从子任务列表构建DAG */
function buildDAGFromSubTasks(subTasks: SubTaskSql[]): DAGGraphSnapshot {
  /* 构建节点 */
  const nodes = subTasks.map((st) => ({
    subTaskId: st.subTaskId,
    title: st.title,
    roleId: st.assignedRoleId ?? '',
    dependencies: [] as string[],
    topologicalLevel: 0,
  }));

  /* 构建依赖映射 */
  const depMap = new Map<string, string[]>();
  for (const st of subTasks) {
    depMap.set(st.subTaskId, []);
  }

  /* Kahn算法拓扑排序 */
  const inDegree = new Map<string, number>();
  for (const node of nodes) {
    inDegree.set(node.subTaskId, 0);
  }

  /* 计算入度（参照LangGraph的图编排，使用实际dependencies字段） */
  for (const st of subTasks) {
    if (st.assignedRoleId) {
      /* 使用子任务的实际依赖关系（参照LangGraph的边定义模式） */
      const deps: string[] = st.dependencies
        ? JSON.parse(st.dependencies)
        : [];
      for (const depId of deps) {
        if (depMap.has(depId)) {
          depMap.get(st.subTaskId)?.push(depId);
          inDegree.set(st.subTaskId, (inDegree.get(st.subTaskId) ?? 0) + 1);
        }
      }
      /* 兜底：如果没有声明依赖，按orderNum顺序构建链式依赖 */
      if (deps.length === 0 && st.orderNum > 1) {
        const prev = subTasks.find(
          (s) => s.orderNum === st.orderNum - 1,
        );
        if (prev) {
          depMap.get(st.subTaskId)?.push(prev.subTaskId);
          inDegree.set(st.subTaskId, (inDegree.get(st.subTaskId) ?? 0) + 1);
        }
      }
    }
  }

  /* 更新节点依赖 */
  for (const node of nodes) {
    node.dependencies = depMap.get(node.subTaskId) ?? [];
  }

  /* 拓扑排序 */
  const queue: string[] = [];
  for (const [id, degree] of inDegree) {
    if (degree === 0) queue.push(id);
  }

  const order: string[] = [];
  const levels = new Map<string, number>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current);
    const currentLevel = levels.get(current) ?? 0;

    for (const node of nodes) {
      if (node.dependencies.includes(current)) {
        const newDegree = (inDegree.get(node.subTaskId) ?? 1) - 1;
        inDegree.set(node.subTaskId, newDegree);
        const existingLevel = levels.get(node.subTaskId) ?? 0;
        levels.set(node.subTaskId, Math.max(existingLevel, currentLevel + 1));
        if (newDegree === 0) queue.push(node.subTaskId);
      }
    }
  }

  /* 更新节点层级 */
  for (const node of nodes) {
    node.topologicalLevel = levels.get(node.subTaskId) ?? 0;
  }

  /* 并行分组 */
  const groupMap = new Map<number, string[]>();
  for (const node of nodes) {
    const group = groupMap.get(node.topologicalLevel) ?? [];
    group.push(node.subTaskId);
    groupMap.set(node.topologicalLevel, group);
  }
  const parallelGroups = Array.from(groupMap.values());

  const hasCycle = order.length < nodes.length;

  return { nodes, topologicalOrder: order, parallelGroups, hasCycle };
}

/* 初始化子任务执行记录 */
function initExecutions(subTasks: SubTaskSql[]): Record<string, SubTaskExecution> {
  const executions: Record<string, SubTaskExecution> = {};
  for (const st of subTasks) {
    executions[st.subTaskId] = {
      subTaskId: st.subTaskId,
      status: 'pending',
      startedAt: null,
      completedAt: null,
      durationMs: null,
      resultSummary: null,
      errorMessage: null,
      retryCount: 0,
      maxRetries: 2,
    };
  }
  return executions;
}

/* 编排路由处理 */
export const groupChatOrchestrationRoutes = {
  /* 启动编排执行 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationStart]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    roomId: string;
    strategy: OrchestrationStrategy;
    maxConcurrency?: number;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.roomId || !data.strategy) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const validStrategies: OrchestrationStrategy[] = ['auto', 'sequential', 'parallel', 'manual'];
    if (!validStrategies.includes(data.strategy)) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_STRATEGY_INVALID', message: 'ORCHESTRATION_STRATEGY_INVALID' } };
    }
    /* 查询任务 */
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_TASK_NOT_FOUND', message: 'ORCHESTRATION_TASK_NOT_FOUND' } };
    }
    if (task.roomId !== data.roomId) {
      return createValidationFailed('任务房间不匹配');
    }
    /* 查询子任务 */
    const subTasksResult = await TaskModel.querySubTasksByParentId(data.taskId);
    if (subTasksResult.list.length === 0) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_NO_SUBTASKS', message: 'ORCHESTRATION_NO_SUBTASKS' } };
    }
    /* 构建DAG */
    const dag = buildDAGFromSubTasks(subTasksResult.list);
    /* 初始化执行记录 */
    const executions = initExecutions(subTasksResult.list);
    const now = Date.now();
    /* 根据策略设置首批子任务状态 */
    if (data.strategy !== 'manual') {
      const firstBatch = dag.parallelGroups[0] ?? [];
      for (const subTaskId of firstBatch) {
        if (executions[subTaskId]) {
          executions[subTaskId].status = 'queued';
        }
      }
    }
    /* 更新任务状态为进行中 */
    await TaskModel.updateTask(data.taskId, { status: 'in_progress', updateTime: now });
    /* 构建编排执行记录 */
    const execution = {
      taskId: data.taskId,
      roomId: data.roomId,
      strategy: data.strategy,
      overallStatus: 'running' as const,
      executions,
      currentConcurrency: 0,
      maxConcurrency: data.maxConcurrency ?? 3,
      startedAt: now,
      completedAt: null,
    };
    return { success: true, data: { success: true, execution, dag }, error: null };
  },

  /* 获取编排状态 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationStatus]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_TASK_NOT_FOUND', message: 'ORCHESTRATION_TASK_NOT_FOUND' } };
    }
    const subTasksResult = await TaskModel.querySubTasksByParentId(data.taskId);
    const dag = buildDAGFromSubTasks(subTasksResult.list);
    const executions = initExecutions(subTasksResult.list);
    /* 从子任务状态同步 */
    for (const st of subTasksResult.list) {
      if (executions[st.subTaskId]) {
        const statusMap: Record<string, SubTaskExecutionStatus> = {
          pending: 'pending',
          assigned: 'queued',
          in_progress: 'running',
          completed: 'completed',
          failed: 'failed',
        };
        executions[st.subTaskId].status = statusMap[st.status] ?? 'pending';
        executions[st.subTaskId].startedAt = st.startedAt;
        executions[st.subTaskId].completedAt = st.completedAt;
        executions[st.subTaskId].resultSummary = st.resultSummary;
      }
    }
    const runningSubTasks = Object.values(executions)
      .filter((e) => e.status === 'running')
      .map((e) => e.subTaskId);
    const pendingQueue = Object.values(executions)
      .filter((e) => e.status === 'queued' || e.status === 'pending')
      .map((e) => e.subTaskId);
    const execution = {
      taskId: data.taskId,
      roomId: task.roomId,
      strategy: 'auto' as OrchestrationStrategy,
      overallStatus: (task.status === 'in_progress' ? 'running' : task.status === 'completed' ? 'completed' : task.status === 'failed' ? 'failed' : 'idle') as 'idle' | 'running' | 'completed' | 'failed' | 'cancelled',
      executions,
      currentConcurrency: runningSubTasks.length,
      maxConcurrency: 3,
      startedAt: null,
      completedAt: task.completedAt,
    };
    return {
      success: true,
      data: { execution, dag, pendingQueue, runningSubTasks, pendingErrors: {} },
      error: null,
    };
  },

  /* 重试失败子任务 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationRetry]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    subTaskId: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.subTaskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const subTask = await TaskModel.querySubTaskById(data.subTaskId);
    if (!subTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    if (subTask.status !== 'failed') {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FAILED', message: 'ORCHESTRATION_SUBTASK_NOT_FAILED' } };
    }
    /* 重置子任务状态为待处理 */
    await TaskModel.updateSubTask(data.subTaskId, {
      status: 'in_progress',
      startedAt: Date.now(),
    });
    return { success: true, data: { success: true }, error: null };
  },

  /* 跳过失败子任务 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationSkip]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    subTaskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.subTaskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const subTask = await TaskModel.querySubTaskById(data.subTaskId);
    if (!subTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    await TaskModel.updateSubTask(data.subTaskId, {
      status: 'completed',
      completedAt: Date.now(),
      resultSummary: '[已跳过]',
    });
    /* 检查父任务是否所有子任务完成 */
    const allSubTasks = await TaskModel.querySubTasksByParentId(subTask.parentTaskId);
    const allDone = allSubTasks.list.every(
      (st) => st.status === 'completed' || st.status === 'failed',
    );
    if (allDone) {
      const allCompleted = allSubTasks.list.every((st) => st.status === 'completed');
      await TaskModel.updateTask(subTask.parentTaskId, {
        status: allCompleted ? 'completed' : 'failed',
        updateTime: Date.now(),
        completedAt: Date.now(),
      });
    }
    return { success: true, data: { success: true }, error: null };
  },

  /* 取消编排执行 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationCancel]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_TASK_NOT_FOUND', message: 'ORCHESTRATION_TASK_NOT_FOUND' } };
    }
    /* 取消所有进行中的子任务 */
    const subTasksResult = await TaskModel.querySubTasksByParentId(data.taskId);
    const cancelledIds: string[] = [];
    for (const st of subTasksResult.list) {
      if (st.status === 'in_progress' || st.status === 'assigned') {
        await TaskModel.updateSubTask(st.subTaskId, { status: 'pending' });
        cancelledIds.push(st.subTaskId);
      }
    }
    await TaskModel.updateTask(data.taskId, {
      status: 'cancelled',
      updateTime: Date.now(),
      completedAt: Date.now(),
    });
    return { success: true, data: { success: true, cancelledSubTaskIds: cancelledIds }, error: null };
  },

  /* 手动触发子任务 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationManualTrigger]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    subTaskId: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.subTaskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const subTask = await TaskModel.querySubTaskById(data.subTaskId);
    if (!subTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    await TaskModel.updateSubTask(data.subTaskId, {
      status: 'in_progress',
      startedAt: Date.now(),
    });
    return { success: true, data: { success: true }, error: null };
  },

  /* 上下文注入（参照agents-uni/chat的ContextManager滑动窗口+Token预算控制） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationInjectContext]: async ({ requestBody }: LogicFuncProps<{
    targetSubTaskId: string;
    targetAgentId: string;
    taskDescription: string;
    subTaskDescription: string;
    precedingOutputs: Array<{
      sourceSubTaskId: string;
      sourceRoleName: string;
      summary: string;
      isDirectDependency: boolean;
      tokenCount: number;
    }>;
    tokenBudget: number;
    sessionKey: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.targetSubTaskId || !data.targetAgentId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    /* 估算基础Token消耗 */
    const baseTokens = estimateTokens(data.taskDescription)
      + estimateTokens(data.subTaskDescription);
    let remainingBudget = data.tokenBudget - baseTokens;
    /* 按优先级排序：直接依赖优先，然后按tokenCount升序（小任务优先） */
    const sorted = [...data.precedingOutputs]
      .sort((a, b) => {
        if (a.isDirectDependency !== b.isDirectDependency) {
          return a.isDirectDependency ? -1 : 1;
        }
        return a.tokenCount - b.tokenCount;
      });
    /* 按预算裁剪（参照agents-uni/chat的ContextManager Token预算控制） */
    const prunedOutputs: typeof data.precedingOutputs = [];
    let usedTokens = baseTokens;
    for (const output of sorted) {
      if (remainingBudget <= 0) break;
      if (output.tokenCount <= remainingBudget) {
        prunedOutputs.push(output);
        usedTokens += output.tokenCount;
        remainingBudget -= output.tokenCount;
      } else if (output.isDirectDependency) {
        /* 直接依赖即使超出预算也保留（截断到预算内） */
        prunedOutputs.push({
          ...output,
          summary: output.summary.slice(0, remainingBudget * 4),
          tokenCount: remainingBudget,
        });
        usedTokens += remainingBudget;
        remainingBudget = 0;
      }
    }
    return {
      success: true,
      data: { success: true, usedTokens, prunedOutputs },
      error: null,
    };
  },

  /* 动态重编排（参照CrewAI Planning Agent replan机制） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationReplan]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    roomId: string;
    replanReason: string;
    newSubTasks: Array<{
      id: string;
      title: string;
      description: string;
      assignedAgent: string;
      dependencies: string[];
      order: number;
    }>;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.roomId || !data.newSubTasks?.length) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_TASK_NOT_FOUND', message: 'ORCHESTRATION_TASK_NOT_FOUND' } };
    }
    /* 查询现有子任务 */
    const existingSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
    const completedIds = new Set(
      existingSubTasks.list
        .filter((st) => st.status === 'completed')
        .map((st) => st.subTaskId),
    );
    /* 合并新子任务（跳过已完成和已存在的） */
    const addedIds: string[] = [];
    const skippedIds: string[] = [];
    for (const subTask of data.newSubTasks) {
      if (completedIds.has(subTask.id) || existingSubTasks.list.some((s) => s.subTaskId === subTask.id)) {
        skippedIds.push(subTask.id);
        continue;
      }
      const now = Date.now();
      await TaskModel.createSubTask({
        subTaskId: subTask.id,
        parentTaskId: data.taskId,
        title: subTask.title,
        description: subTask.description,
        assignedAgentId: null,
        assignedRoleId: subTask.assignedAgent,
        status: 'pending',
        priority: 'medium',
        orderNum: subTask.order,
        estimatedDurationMs: null,
        actualDurationMs: null,
        resultSummary: null,
        createTime: now,
        startedAt: null,
        completedAt: null,
      });
      addedIds.push(subTask.id);
    }
    /* 重新构建DAG */
    const allSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
    const dag = buildDAGFromSubTasks(allSubTasks.list);
    return {
      success: true,
      data: {
        success: true,
        addedSubTaskIds: addedIds,
        skippedSubTaskIds: skippedIds,
        dag,
      },
      error: null,
    };
  },

  /* 移除失败节点并解锁下游（参照LangGraph的条件边和动态图修改） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationRemoveNode]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    subTaskId: string;
    unlockDownstream: boolean;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.subTaskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const subTask = await TaskModel.querySubTaskById(data.subTaskId);
    if (!subTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    /* 将子任务标记为已跳过 */
    await TaskModel.updateSubTask(data.subTaskId, {
      status: 'completed',
      completedAt: Date.now(),
      resultSummary: '[已移除-节点失败]',
    });
    /* 解锁下游节点 */
    const unlockedIds: string[] = [];
    if (data.unlockDownstream) {
      const allSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
      for (const st of allSubTasks.list) {
        if (st.status !== 'pending') continue;
        const deps = JSON.parse(st.dependencies || '[]') as string[];
        if (deps.includes(data.subTaskId)) {
          /* 移除对失败节点的依赖 */
          const newDeps = deps.filter((d: string) => d !== data.subTaskId);
          await TaskModel.updateSubTask(st.subTaskId, {
            dependencies: JSON.stringify(newDeps),
          });
          /* 如果没有剩余依赖，标记为就绪 */
          if (newDeps.length === 0) {
            unlockedIds.push(st.subTaskId);
          }
        }
      }
    }
    /* 重新构建DAG */
    const allSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
    const dag = buildDAGFromSubTasks(allSubTasks.list);
    return {
      success: true,
      data: { success: true, removedSubTaskId: data.subTaskId, unlockedSubTaskIds: unlockedIds, dag },
      error: null,
    };
  },

  /* 添加依赖关系（参照LangGraph的动态边添加） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationAddDependency]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    fromSubTaskId: string;
    toSubTaskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.fromSubTaskId || !data.toSubTaskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    if (data.fromSubTaskId === data.toSubTaskId) {
      return { success: false, data: null, error: { code: 'SELF_DEPENDENCY_NOT_ALLOWED', message: 'SELF_DEPENDENCY_NOT_ALLOWED' } };
    }
    const toSubTask = await TaskModel.querySubTaskById(data.toSubTaskId);
    if (!toSubTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    const deps = JSON.parse(toSubTask.dependencies || '[]') as string[];
    if (deps.includes(data.fromSubTaskId)) {
      return { success: false, data: null, error: { code: 'DEPENDENCY_ALREADY_EXISTS', message: 'DEPENDENCY_ALREADY_EXISTS' } };
    }
    deps.push(data.fromSubTaskId);
    await TaskModel.updateSubTask(data.toSubTaskId, {
      dependencies: JSON.stringify(deps),
    });
    /* 重新构建DAG并检查循环 */
    const allSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
    const dag = buildDAGFromSubTasks(allSubTasks.list);
    if (dag.hasCycle) {
      /* 回滚：移除刚添加的依赖 */
      const rolledBackDeps = deps.filter((d: string) => d !== data.fromSubTaskId);
      await TaskModel.updateSubTask(data.toSubTaskId, {
        dependencies: JSON.stringify(rolledBackDeps),
      });
      return { success: false, data: null, error: { code: 'CIRCULAR_DEPENDENCY_DETECTED', message: 'CIRCULAR_DEPENDENCY_DETECTED' } };
    }
    return {
      success: true,
      data: { success: true, fromSubTaskId: data.fromSubTaskId, toSubTaskId: data.toSubTaskId, dag },
      error: null,
    };
  },

  /* 移除依赖关系（参照LangGraph的动态边移除） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationRemoveDependency]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    fromSubTaskId: string;
    toSubTaskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.fromSubTaskId || !data.toSubTaskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const toSubTask = await TaskModel.querySubTaskById(data.toSubTaskId);
    if (!toSubTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    const deps = JSON.parse(toSubTask.dependencies || '[]') as string[];
    const newDeps = deps.filter((d: string) => d !== data.fromSubTaskId);
    if (newDeps.length === deps.length) {
      return { success: false, data: null, error: { code: 'DEPENDENCY_NOT_FOUND', message: 'DEPENDENCY_NOT_FOUND' } };
    }
    await TaskModel.updateSubTask(data.toSubTaskId, {
      dependencies: JSON.stringify(newDeps),
    });
    const allSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
    const dag = buildDAGFromSubTasks(allSubTasks.list);
    return {
      success: true,
      data: { success: true, fromSubTaskId: data.fromSubTaskId, toSubTaskId: data.toSubTaskId, dag },
      error: null,
    };
  },

  /* 滑动窗口上下文选择（参照agents-uni/chat的ContextManager滑动窗口） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationContextBySlidingWindow]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    windowSize: number;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const windowSize = Math.max(1, Math.min(data.windowSize ?? CONTEXT_WINDOW_SIZE_DEFAULT, CONTEXT_WINDOW_SIZE_MAX));
    const subTasksResult = await TaskModel.querySubTasksByParentId(data.taskId);
    const completed = subTasksResult.list
      .filter((st) => st.status === 'completed' && st.resultSummary)
      .sort((a, b) => (b.completedAt ?? 0) - (a.completedAt ?? 0))
      .slice(0, windowSize);
    const selected = completed.map((st) => ({
      subTaskId: st.subTaskId,
      title: st.title,
      resultSummary: st.resultSummary ?? '',
      completedAt: st.completedAt,
    }));
    return {
      success: true,
      data: { success: true, selected, windowSize },
      error: null,
    };
  },

  /* Token预算上下文选择（参照agents-uni/chat的ContextManager Token预算） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationContextByTokenBudget]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    maxTokens: number;
    directDepIds: string[];
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const maxTokens = Math.max(CONTEXT_TOKEN_BUDGET_MIN, Math.min(data.maxTokens ?? CONTEXT_TOKEN_BUDGET_DEFAULT, CONTEXT_TOKEN_BUDGET_MAX));
    const directDepIds = new Set(data.directDepIds ?? []);
    const subTasksResult = await TaskModel.querySubTasksByParentId(data.taskId);
    const completed = subTasksResult.list
      .filter((st) => st.status === 'completed' && st.resultSummary);
    /* 估算Token数（使用统一估算函数） */
    const withTokens = completed.map((st) => ({
      subTaskId: st.subTaskId,
      title: st.title,
      resultSummary: st.resultSummary ?? '',
      completedAt: st.completedAt,
      tokenCount: estimateTokens(st.resultSummary ?? ''),
      isDirectDependency: directDepIds.has(st.subTaskId),
    }));
    /* 按优先级排序：直接依赖优先 */
    withTokens.sort((a, b) => {
      if (a.isDirectDependency !== b.isDirectDependency) {
        return a.isDirectDependency ? -1 : 1;
      }
      return 0;
    });
    let usedTokens = 0;
    const selected: typeof withTokens = [];
    for (const item of withTokens) {
      if (usedTokens + item.tokenCount <= maxTokens) {
        selected.push(item);
        usedTokens += item.tokenCount;
      } else if (item.isDirectDependency) {
        selected.push(item);
        usedTokens += item.tokenCount;
        break;
      }
    }
    return {
      success: true,
      data: { success: true, selected, usedTokens, maxTokens },
      error: null,
    };
  },

  /* 摘要模式上下文选择（参照agentUniverse的Express阶段） */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationContextBySummary]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    maxChars: number;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const maxChars = Math.max(CONTEXT_SUMMARY_CHARS_MIN, Math.min(data.maxChars ?? CONTEXT_SUMMARY_CHARS_DEFAULT, CONTEXT_SUMMARY_CHARS_MAX));
    const subTasksResult = await TaskModel.querySubTasksByParentId(data.taskId);
    const completed = subTasksResult.list
      .filter((st) => st.status === 'completed' && st.resultSummary);
    const truncated = completed.map((st) => {
      const summary = st.resultSummary ?? '';
      const isTruncated = summary.length > maxChars;
      return {
        subTaskId: st.subTaskId,
        title: st.title,
        resultSummary: isTruncated ? summary.slice(0, maxChars) + '\n...(已截断)' : summary,
        completedAt: st.completedAt,
        truncated: isTruncated,
      };
    });
    return {
      success: true,
      data: { success: true, selected: truncated, maxChars },
      error: null,
    };
  },

  /* Agent间委托子任务（参照CrewAI delegation + LangGraph create_handoff_tool）
   * 允许Agent将当前子任务委托给另一个Agent执行
   * 委托后原Agent的子任务状态变为delegated，新Agent获得新子任务
   */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationDelegateTask]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    subTaskId: string;
    fromAgentId: string;
    toAgentId: string;
    toRoleId: string;
    delegationReason: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.subTaskId || !data.fromAgentId || !data.toAgentId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const subTask = await TaskModel.querySubTaskById(data.subTaskId);
    if (!subTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    if (subTask.status !== 'running' && subTask.status !== 'pending') {
      return { success: false, data: null, error: { code: 'SUBTASK_NOT_DELEGATABLE', message: 'SUBTASK_NOT_DELEGATABLE' } };
    }
    /* 标记原子任务为已委托 */
    await TaskModel.updateSubTask(data.subTaskId, {
      status: 'completed',
      completedAt: Date.now(),
      resultSummary: `[已委托给${data.toAgentId}] ${data.delegationReason}`,
    });
    /* 创建委托子任务（参照CrewAI的allow_delegation机制） */
    const delegatedSubTaskId = `st_del_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    await TaskModel.createSubTask({
      subTaskId: delegatedSubTaskId,
      parentTaskId: data.taskId,
      title: `[委托] ${subTask.title}`,
      description: `${subTask.description}\n\n委托原因: ${data.delegationReason}\n原负责Agent: ${data.fromAgentId}`,
      assignedAgentId: data.toAgentId,
      assignedRoleId: data.toRoleId,
      status: 'pending',
      priority: subTask.priority ?? 'medium',
      orderNum: subTask.orderNum,
      estimatedDurationMs: subTask.estimatedDurationMs,
      actualDurationMs: null,
      resultSummary: null,
      createTime: now,
      startedAt: null,
      completedAt: null,
    });
    /* 重新构建DAG */
    const allSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
    const dag = buildDAGFromSubTasks(allSubTasks.list);
    return {
      success: true,
      data: {
        success: true,
        originalSubTaskId: data.subTaskId,
        delegatedSubTaskId,
        fromAgentId: data.fromAgentId,
        toAgentId: data.toAgentId,
        dag,
      },
      error: null,
    };
  },

  /* Agent间切换（参照LangGraph create_handoff_tool）
   * 将当前正在执行的子任务从一个Agent切换到另一个Agent
   * 与委托不同，切换不创建新子任务，而是修改现有子任务的负责人
   */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationHandoff]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    subTaskId: string;
    fromAgentId: string;
    toAgentId: string;
    toRoleId: string;
    handoffReason: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.subTaskId || !data.fromAgentId || !data.toAgentId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const subTask = await TaskModel.querySubTaskById(data.subTaskId);
    if (!subTask) {
      return { success: false, data: null, error: { code: 'ORCHESTRATION_SUBTASK_NOT_FOUND', message: 'ORCHESTRATION_SUBTASK_NOT_FOUND' } };
    }
    if (subTask.status === 'completed') {
      return { success: false, data: null, error: { code: 'SUBTASK_ALREADY_COMPLETED', message: 'SUBTASK_ALREADY_COMPLETED' } };
    }
    /* 更新子任务负责人（参照LangGraph的handoff机制） */
    await TaskModel.updateSubTask(data.subTaskId, {
      assignedAgentId: data.toAgentId,
      assignedRoleId: data.toRoleId,
      status: 'pending',
    });
    /* 重新构建DAG */
    const allSubTasks = await TaskModel.querySubTasksByParentId(data.taskId);
    const dag = buildDAGFromSubTasks(allSubTasks.list);
    return {
      success: true,
      data: {
        success: true,
        subTaskId: data.subTaskId,
        fromAgentId: data.fromAgentId,
        toAgentId: data.toAgentId,
        handoffReason: data.handoffReason,
        dag,
      },
      error: null,
    };
  },

  /* 保存编排快照 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotSave]: async ({ requestBody }: LogicFuncProps<{
    snapshot: OrchestrationSnapshotDTO;
  }, unknown>) => {
    const data = requestBody.body;
    const snapshot = data.snapshot;
    if (!snapshot?.id || !snapshot.taskId || !snapshot.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const validationError = await validateSnapshotConsistency(snapshot);
    if (validationError) return validationError;
    const now = Date.now();
    await OrchestrationSnapshotModel.upsertSnapshot({
      snapshotId: snapshot.id,
      taskId: snapshot.taskId,
      roomId: snapshot.roomId,
      revision: snapshot.revision,
      execution: JSON.stringify(snapshot.execution),
      dag: snapshot.dag ? JSON.stringify(snapshot.dag) : null,
      pendingQueue: JSON.stringify(snapshot.pendingQueue),
      runningSubTasks: JSON.stringify(snapshot.runningSubTasks),
      pendingErrors: JSON.stringify(snapshot.pendingErrors),
      resumeFromNodeId: snapshot.resumeFromNodeId,
      lastError: snapshot.lastError,
      createdAt: snapshot.createdAt,
      updatedAt: snapshot.updatedAt,
      createTime: now,
      updateTime: now,
    });
    const saved = await OrchestrationSnapshotModel.queryBySnapshotId(snapshot.id);
    return {
      success: true,
      data: saved ? sqlToSnapshot(saved) : snapshot,
      error: null,
    };
  },

  /* 获取任务最新编排快照 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotLatest]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const snapshot = await OrchestrationSnapshotModel.queryLatestByTaskId(data.taskId);
    return {
      success: true,
      data: snapshot ? sqlToSnapshot(snapshot) : null,
      error: null,
    };
  },

  /* 获取房间编排快照列表 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotList]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    page?: number;
    pageSize?: number;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const page = data.page ?? 1;
    const pageSize = data.pageSize ?? 20;
    const result = await OrchestrationSnapshotModel.queryByRoomId(data.roomId, page, pageSize);
    return {
      success: true,
      data: {
        list: result.list.map(sqlToSnapshot),
        total: result.total,
        page: result.page,
        pageSize: result.pageSize,
      },
      error: null,
    };
  },

  /* 恢复任务最新编排快照 */
  [NodeIPCServerUrl.OpenClawGroupChatOrchestrationSnapshotRestore]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    roomId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId || !data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) return createValidationFailed('任务不存在');
    if (task.roomId !== data.roomId) return createValidationFailed('任务房间不匹配');
    const snapshot = await OrchestrationSnapshotModel.queryLatestByTaskId(data.taskId);
    return {
      success: true,
      data: buildRestoreState(snapshot ? sqlToSnapshot(snapshot) : null),
      error: null,
    };
  },
};
