// info 定时任务管理 API handler
import { ScheduledTaskStore } from '../../store/ai/scheduledTask';
import type { ScheduledTaskConfig } from '../../store/ai/scheduledTask';
import { agentJobsService } from '../../../aiRuntime/agents/AgentJobsService';

// ====== 简单 Cron 解析器 ======

/** 解析 cron 字段，返回匹配的值集合 */
function parseCronField(field: string, min: number, max: number): Set<number> {
  const values = new Set<number>();

  // 逗号分隔列表
  const parts = field.split(',');
  for (const part of parts) {
    if (part === '*') {
      // 通配符：所有值
      for (let i = min; i <= max; i++) values.add(i);
    } else if (part.includes('/')) {
      // 步进：*/5 或 1-10/2
      const [range, stepStr] = part.split('/');
      const step = parseInt(stepStr, 10);
      if (isNaN(step) || step <= 0) continue;

      let rangeStart = min;
      let rangeEnd = max;
      if (range !== '*') {
        const rangeParts = range.split('-');
        rangeStart = parseInt(rangeParts[0], 10);
        rangeEnd = rangeParts.length > 1 ? parseInt(rangeParts[1], 10) : max;
      }
      if (isNaN(rangeStart) || isNaN(rangeEnd)) continue;

      for (let i = rangeStart; i <= rangeEnd; i += step) {
        values.add(i);
      }
    } else if (part.includes('-')) {
      // 范围：1-5
      const [startStr, endStr] = part.split('-');
      const start = parseInt(startStr, 10);
      const end = parseInt(endStr, 10);
      if (!isNaN(start) && !isNaN(end)) {
        for (let i = start; i <= end; i++) values.add(i);
      }
    } else {
      // 单个值
      const val = parseInt(part, 10);
      if (!isNaN(val)) values.add(val);
    }
  }

  return values;
}

/** 检查当前时间是否匹配 cron 表达式 */
function matchesCron(cron: string, now: Date = new Date()): boolean {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return false;

  const [minuteField, hourField, dayField, monthField, dowField] = fields;

  const minutes = parseCronField(minuteField, 0, 59);
  const hours = parseCronField(hourField, 0, 23);
  const days = parseCronField(dayField, 1, 31);
  const months = parseCronField(monthField, 1, 12);
  const dows = parseCronField(dowField, 0, 7);

  // 转换 day-of-week: 0 和 7 都表示周日
  const dow = now.getDay();

  return (
    minutes.has(now.getMinutes()) &&
    hours.has(now.getHours()) &&
    days.has(now.getDate()) &&
    months.has(now.getMonth() + 1) &&
    (dows.has(dow) || (dow === 0 && dows.has(7)))
  );
}

/** 计算下次执行时间 */
function computeNextRun(cron: string): Date | null {
  const now = new Date();
  // 检查接下来 24 小时
  for (let i = 0; i < 24 * 60; i++) {
    const check = new Date(now.getTime() + i * 60 * 1000);
    if (matchesCron(cron, check)) {
      return check;
    }
  }
  return null;
}

// ====== 定时任务调度器 ======

let schedulerInterval: NodeJS.Timeout | null = null;
let initialized = false;

/** 初始化调度器：从 DB 加载所有启用的任务 */
async function initScheduler(): Promise<void> {
  if (initialized) return;
  initialized = true;

  agentJobsService.init();
  startPolling();
}

/** 启动轮询（每 60 秒检查一次） */
function startPolling(): void {
  if (schedulerInterval) return;
  schedulerInterval = setInterval(() => {
    checkAndRunTasks().catch(() => {});
  }, 60 * 1000);
  // 立即执行一次
  checkAndRunTasks().catch(() => {});
}

/** 检查并执行到期的任务 */
async function checkAndRunTasks(): Promise<void> {
  try {
    const tasks = await ScheduledTaskStore.getAll();
    const now = new Date();

    for (const task of tasks) {
      if (!task.enabled) continue;

      // 检查是否匹配当前时间
      if (matchesCron(task.cron, now)) {
        // 更新 lastRun
        const isoNow = now.toISOString();
        const nextRunDate = computeNextRun(task.cron);
        const nextIso = nextRunDate?.toISOString() || null;
        await ScheduledTaskStore.updateTask(task.id, { lastRun: isoNow, nextRun: nextIso });

        // 触发 AgentJobsService 执行
        try {
          await agentJobsService.triggerTask(task.id);
        } catch {
          // 执行失败不阻塞调度
        }
      }
    }
  } catch {
    // 检查失败不阻塞轮询
  }
}

// ====== API Handlers ======

/** 获取任务列表 */
export async function listHandler(): Promise<{ data: ScheduledTaskConfig[] }> {
  const tasks = await ScheduledTaskStore.getAll();
  return { data: tasks };
}

/** 创建任务 */
export async function createHandler({
  requestBody,
}: {
  requestBody: { body: Omit<ScheduledTaskConfig, 'id' | 'lastRun' | 'nextRun'> };
}): Promise<{ data: ScheduledTaskConfig }> {
  const { name, cron, prompt, agentId, channelId, enabled } = requestBody.body;
  const id = `task_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const nextRunDate = computeNextRun(cron);
  const task: ScheduledTaskConfig = {
    id,
    name,
    cron,
    prompt,
    agentId: agentId || 'default',
    channelId: channelId || 'dingtalk',
    enabled: enabled !== false,
    lastRun: null,
    nextRun: nextRunDate?.toISOString() || null,
  };

  await ScheduledTaskStore.createTask(task);
  return { data: task };
}

/** 更新任务 */
export async function updateHandler({
  requestBody,
}: {
  requestBody: { body: { id: string; patch: Partial<ScheduledTaskConfig> } };
}): Promise<{ data: { ok: boolean } }> {
  const { id, patch } = requestBody.body;

  // 如果更新了 cron 或 enabled，重新计算 nextRun
  if (patch.cron !== undefined || patch.enabled !== undefined) {
    const existing = await ScheduledTaskStore.getById(id);
    if (existing) {
      const cron = patch.cron ?? existing.cron;
      const enabled = patch.enabled ?? existing.enabled;
      if (enabled) {
        const nextRunDate = computeNextRun(cron);
        patch.nextRun = nextRunDate?.toISOString() || null;
      } else {
        patch.nextRun = null;
      }
    }
  }

  await ScheduledTaskStore.updateTask(id, patch);
  return { data: { ok: true } };
}

/** 删除任务 */
export async function deleteHandler({
  requestBody,
}: {
  requestBody: { body: { id: string } };
}): Promise<{ data: { ok: boolean } }> {
  const { id } = requestBody.body;
  await ScheduledTaskStore.deleteTask(id);
  return { data: { ok: true } };
}

/** 切换任务启用状态 */
export async function toggleHandler({
  requestBody,
}: {
  requestBody: { body: { id: string; enabled: boolean } };
}): Promise<{ data: { ok: boolean } }> {
  const { id, enabled } = requestBody.body;
  const patch: Partial<ScheduledTaskConfig> = { enabled };

  if (enabled) {
    const existing = await ScheduledTaskStore.getById(id);
    if (existing) {
      const nextRunDate = computeNextRun(existing.cron);
      patch.nextRun = nextRunDate?.toISOString() || null;
    }
  } else {
    patch.nextRun = null;
  }

  await ScheduledTaskStore.updateTask(id, patch);
  return { data: { ok: true } };
}

/** 立即触发任务 */
export async function triggerHandler({
  requestBody,
}: {
  requestBody: { body: { id: string } };
}): Promise<{ data: { ok: boolean } }> {
  const { id } = requestBody.body;
  const task = await ScheduledTaskStore.getById(id);
  if (!task) {
    throw new Error('任务不存在');
  }

  const now = new Date();
  const isoNow = now.toISOString();
  const nextRunDate = computeNextRun(task.cron);
  const nextIso = nextRunDate?.toISOString() || null;
  await ScheduledTaskStore.updateTask(id, { lastRun: isoNow, nextRun: nextIso });

  // 使用 AgentJobsService 执行
  agentJobsService.init();
  await agentJobsService.triggerTask(task.id);

  return { data: { ok: true } };
}

// 初始化调度器（模块加载时自动启动）
initScheduler();