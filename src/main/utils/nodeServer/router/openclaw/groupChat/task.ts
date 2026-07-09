import { NodeIPCServerUrl } from '../../../consts/router';
import type { LogicFuncProps } from '../../index';
import { TaskModel } from '../../../store/groupChat/taskModel';
import type { TaskSql, SubTaskSql } from '../../../store/groupChat/taskModel';
import { RoomModel } from '../../../store/groupChat/roomModel';
import { RoleModel } from '../../../store/groupChat/roleModel';
import { injectToAgent } from './gatewayRpc';

/* 任务描述最大长度 */
const MAX_TASK_DESC_LENGTH = 2000;

/* 将子任务SQL行转换为前端期望的SubTask格式 */
function sqlToSubTask(row: SubTaskSql) {
  return {
    id: row.subTaskId,
    parentTaskId: row.parentTaskId,
    title: row.title,
    description: row.description,
    assignedAgentId: row.assignedAgentId,
    assignedRoleId: row.assignedRoleId,
    status: row.status,
    priority: row.priority,
    order: row.orderNum,
    estimatedDurationMs: row.estimatedDurationMs,
    actualDurationMs: row.actualDurationMs,
    resultSummary: row.resultSummary,
    createdAt: row.createTime,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    /* 将JSON字符串解析为依赖对象数组 */
    dependencies: row.dependencies ? JSON.parse(row.dependencies) : [],
  };
}

/* 将SQL行转换为前端Task格式 */
async function sqlToTask(row: TaskSql): Promise<{
  id: string;
  roomId: string;
  title: string;
  description: string;
  status: string;
  priority: string;
  createdBy: string;
  subTasks: ReturnType<typeof sqlToSubTask>[];
  dependencies: Array<{ predecessorId: string; successorId: string; type: string }>;
  coordinatorAgentId: string | null;
  decompositionMessageId: string | null;
  createdAt: number;
  updatedAt: number;
  completedAt: number | null;
}> {
  /* 查询子任务 */
  const subTasksResult = await TaskModel.querySubTasksByParentId(row.taskId);
  return {
    id: row.taskId,
    roomId: row.roomId,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    createdBy: row.createdBy,
    subTasks: subTasksResult.list.map(sqlToSubTask),
    dependencies: row.dependencies ? JSON.parse(row.dependencies) : [],
    coordinatorAgentId: row.coordinatorAgentId,
    decompositionMessageId: row.decompositionMessageId,
    createdAt: row.createTime,
    updatedAt: row.updateTime,
    completedAt: row.completedAt,
  };
}

/* 任务路由处理 */
export const groupChatTaskRoutes = {
  /* 发布任务 */
  [NodeIPCServerUrl.OpenClawGroupChatTaskPublish]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    description: string;
    /* 任务优先级（对齐前端PublishTaskParams.priority必填） */
    priority: string;
    context?: string | null;
  }, unknown>) => {
    const data = requestBody.body;
    /* 校验描述必填 */
    if (!data.description || !data.description.trim()) {
      return { success: false, data: null, error: { code: 'TASK_DESCRIPTION_REQUIRED', message: '任务描述不能为空' } };
    }
    /* 校验描述长度 */
    if (data.description.length > MAX_TASK_DESC_LENGTH) {
      return { success: false, data: null, error: { code: 'TASK_DESCRIPTION_TOO_LONG', message: '任务描述过长' } };
    }
    /* 校验房间是否存在 */
    const room = await RoomModel.queryRoomById(data.roomId);
    if (!room) {
      return { success: false, data: null, error: { code: 'ROOM_NOT_FOUND', message: '房间不存在' } };
    }
    /* 查询房间绑定的协调者Agent */
    const coordinator = await RoleModel.queryCoordinatorBinding(data.roomId);
    /* 生成任务唯一ID */
    const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const now = Date.now();
    /* 从描述中提取标题（取第一行或前50字符） */
    const titleLine = data.description.split('\n')[0];
    const title = titleLine.length > 50 ? titleLine.slice(0, 50) + '...' : titleLine;
    /* 创建任务主记录 */
    await TaskModel.createTask({
      taskId,
      roomId: data.roomId,
      title,
      description: data.description.trim(),
      status: coordinator ? 'decomposing' : 'pending',
      priority: data.priority,
      createdBy: 'user',
      coordinatorAgentId: coordinator ? coordinator.agentId : null,
      decompositionMessageId: null,
      dependencies: null,
      createTime: now,
      updateTime: now,
      completedAt: null,
    });
    /* 查询并返回新任务 */
    const savedTask = await TaskModel.queryTaskById(taskId);
    if (!savedTask) {
      return { success: false, data: null, error: { code: 'CREATE_FAILED', message: '创建失败' } };
    }
    /* 触发协调者Agent进行任务拆解（参照ChatDev的chat_chain.py任务分发） */
    if (coordinator) {
      try {
        /* 查询协调者绑定的角色信息 */
        const coordinatorRole = await RoleModel.queryRoleById(coordinator.roleId);
        /* 构建拆解指令注入协调者Agent */
        const decompositionPrompt = buildDecompositionPrompt(
          taskId,
          data.description.trim(),
          data.priority,
          data.context ?? null,
          coordinatorRole,
        );
        /* 通过chat.inject运行时注入拆解指令 */
        await injectToAgent(coordinator.agentId, decompositionPrompt, 'task_decomposition');
      } catch {
        /* 拆解触发失败时回退任务状态为pending，不阻塞发布流程 */
        await TaskModel.updateTask(taskId, { status: 'pending', updateTime: Date.now() });
      }
    }
    const result = await sqlToTask(savedTask);
    return { success: true, data: result, error: null };
  },

  /* 查询任务列表 */
  [NodeIPCServerUrl.OpenClawGroupChatTaskList]: async ({ requestBody }: LogicFuncProps<{
    roomId: string;
    status?: string | null;
    page?: string | number;
    pageSize?: string | number;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.roomId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const page = Number(data.page ?? 1);
    const pageSize = Number(data.pageSize ?? 20);
    const result = await TaskModel.queryTasks(
      data.roomId,
      data.status ?? null,
      page,
      pageSize,
    );
    const tasks = [];
    for (const row of result.list) {
      tasks.push(await sqlToTask(row));
    }
    return { success: true, data: { tasks, total: result.total }, error: null };
  },

  /* 查询任务详情 */
  [NodeIPCServerUrl.OpenClawGroupChatTaskDetail]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'TASK_NOT_FOUND', message: '任务不存在' } };
    }
    const result = await sqlToTask(task);
    return { success: true, data: result, error: null };
  },

  /* 确认拆解 */
  [NodeIPCServerUrl.OpenClawGroupChatTaskConfirmDecomposition]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
    confirmed: boolean;
    adjustedSubTasks?: Array<{
      title: string;
      description: string;
      /* 兼容前端发送的assignedRoleId和后端期望的suggestedRoleId */
      suggestedRoleId?: string;
      assignedRoleId?: string;
      /* 兼容前端发送的assignedAgentId和后端期望的suggestedAgentId */
      suggestedAgentId?: string | null;
      assignedAgentId?: string | null;
      order: number;
      priority: string;
      estimatedDurationMs: number | null;
    }> | null;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'TASK_NOT_FOUND', message: '任务不存在' } };
    }
    if (task.status !== 'awaiting_confirmation') {
      return { success: false, data: null, error: { code: 'INVALID_STATUS', message: 'INVALID_STATUS' } };
    }
    const now = Date.now();
    if (!data.confirmed) {
      /* 拒绝拆解，回退到待处理 */
      await TaskModel.updateTask(data.taskId, { status: 'pending', updateTime: now });
      return { success: true, data: true, error: null };
    }
    /* 确认拆解，创建子任务 */
    const subTasks = data.adjustedSubTasks ?? [];
    const subTaskItems = subTasks.map((st: { title: string; description: string; suggestedRoleId?: string; assignedRoleId?: string; suggestedAgentId?: string | null; assignedAgentId?: string | null; order: number; priority: string; estimatedDurationMs: number | null }, idx: number) => ({
      subTaskId: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${idx}`,
      parentTaskId: data.taskId,
      title: st.title,
      description: st.description,
      /* 优先使用suggestedRoleId，回退到assignedRoleId（兼容前端字段名） */
      assignedAgentId: st.suggestedAgentId ?? st.assignedAgentId ?? null,
      assignedRoleId: st.suggestedRoleId ?? st.assignedRoleId ?? null,
      status: 'assigned',
      priority: st.priority ?? 'medium',
      orderNum: st.order ?? idx,
      estimatedDurationMs: st.estimatedDurationMs ?? null,
      actualDurationMs: null,
      resultSummary: null,
      createTime: now,
      startedAt: null,
      completedAt: null,
    }));
    await TaskModel.batchCreateSubTasks(subTaskItems);
    /* 更新任务状态为已分配 */
    await TaskModel.updateTask(data.taskId, { status: 'assigned', updateTime: now });
    return { success: true, data: true, error: null };
  },

  /* 取消任务 */
  [NodeIPCServerUrl.OpenClawGroupChatTaskCancel]: async ({ requestBody }: LogicFuncProps<{
    taskId: string;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.taskId) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const task = await TaskModel.queryTaskById(data.taskId);
    if (!task) {
      return { success: false, data: null, error: { code: 'TASK_NOT_FOUND', message: '任务不存在' } };
    }
    if (task.status === 'completed' || task.status === 'cancelled') {
      return { success: false, data: null, error: { code: 'INVALID_STATUS', message: 'INVALID_STATUS' } };
    }
    const now = Date.now();
    await TaskModel.updateTask(data.taskId, { status: 'cancelled', updateTime: now, completedAt: now });
    return { success: true, data: true, error: null };
  },

  /* 更新子任务状态 */
  [NodeIPCServerUrl.OpenClawGroupChatSubTaskUpdateStatus]: async ({ requestBody }: LogicFuncProps<{
    subTaskId: string;
    status: string;
    resultSummary?: string | null;
  }, unknown>) => {
    const data = requestBody.body;
    if (!data.subTaskId || !data.status) {
      return { success: false, data: null, error: { code: 'VALIDATION_FAILED', message: '参数校验失败' } };
    }
    const subTask = await TaskModel.querySubTaskById(data.subTaskId);
    if (!subTask) {
      return { success: false, data: null, error: { code: 'SUBTASK_NOT_FOUND', message: '子任务不存在' } };
    }
    const now = Date.now();
    const updateData: Record<string, unknown> = { status: data.status };
    if (data.status === 'in_progress') {
      updateData.startedAt = now;
    }
    if (data.status === 'completed' || data.status === 'failed') {
      updateData.completedAt = now;
    }
    if (data.resultSummary !== undefined) {
      updateData.resultSummary = data.resultSummary;
    }
    await TaskModel.updateSubTask(data.subTaskId, updateData);
    /* 检查父任务是否所有子任务都已完成 */
    if (data.status === 'completed' || data.status === 'failed') {
      const allSubTasks = await TaskModel.querySubTasksByParentId(subTask.parentTaskId);
      const allDone = allSubTasks.list.every(
        (st) => st.status === 'completed' || st.status === 'failed',
      );
      if (allDone) {
        const allCompleted = allSubTasks.list.every((st) => st.status === 'completed');
        await TaskModel.updateTask(subTask.parentTaskId, {
          status: allCompleted ? 'completed' : 'failed',
          updateTime: now,
          completedAt: now,
        });
      }
    }
    return { success: true, data: true, error: null };
  },
};

/* 构建任务拆解指令（参照CrewAI Planning Agent _parse_steps + ChatDev chat_chain.py）
 * 要求协调者Agent将任务拆解为结构化子任务JSON
 * @param taskId 任务ID
 * @param description 任务描述
 * @param priority 任务优先级
 * @param context 附加上下文
 * @param coordinatorRole 协调者角色信息
 * @returns 拆解指令字符串
 */
function buildDecompositionPrompt(
  taskId: string,
  description: string,
  priority: string,
  context: string | null,
  coordinatorRole: { name: string; role: string; goal: string } | null,
): string {
  const roleName = coordinatorRole?.name ?? '协调者';
  const contextSection = context ? `\n\n附加上下文：${context}` : '';

  return `[任务拆解指令]
作为${roleName}，你需要将以下任务拆解为可执行的子任务列表。

任务ID：${taskId}
任务描述：${description}
优先级：${priority}${contextSection}

请按以下JSON格式输出拆解结果（不要输出其他内容，直接输出JSON）：
\`\`\`json
{
  "subTasks": [
    {
      "title": "子任务标题",
      "description": "子任务详细描述",
      "suggestedRoleId": "建议负责的角色ID（如有）",
      "suggestedAgentId": null,
      "order": 1,
      "priority": "medium",
      "estimatedDurationMs": null
    }
  ],
  "dependencies": [
    {
      "predecessorId": "前置子任务序号（如1）",
      "successorId": "后续子任务序号（如2）",
      "type": "finish_to_start"
    }
  ],
  "reasoning": "拆解思路说明"
}
\`\`\`

拆解要求：
1. 每个子任务应明确、可执行，有清晰的完成标准
2. 子任务之间通过dependencies定义执行顺序和依赖关系
3. 尽量让子任务之间可以并行执行，减少不必要的依赖
4. 每个子任务建议分配给最合适的角色`;
}
