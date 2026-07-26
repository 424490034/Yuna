// info AgentJobsService - Agent 定时任务服务
// info 注册和管理 Agent 定时任务，通过内部调度器执行
// info 支持间隔调度、单次调度、立即触发、取消和熔断

import { aiLogger } from '../../logger';
import {
  agentTaskJobHandler,
  setServiceAccessor,
  type JobHandler,
  type JobSettledEvent,
  type JobTerminalStatus,
} from './agentTaskJobHandler';
import type { AgentTaskInput } from './runAgentTask';

const logger = aiLogger;

// info 调度配置
export interface ScheduleConfig {
  // info 调度类型
  kind: 'interval' | 'once';
  // info 间隔时间（毫秒），interval 类型时必填
  everyMs?: number;
  // info 执行时间戳（毫秒），once 类型时必填
  atMs?: number;
}

// info 调度任务输入
export interface ScheduleTaskInput {
  // info 任务 ID（可选，未提供时自动生成）
  taskId?: string;
  // info 作业类型
  type: string;
  // info 作业输入
  input: AgentTaskInput;
  // info 调度配置
  schedule: ScheduleConfig;
  // info 是否启用，默认 true
  enabled?: boolean;
}

// info 调度任务信息（对外暴露）
export interface ScheduledTaskInfo {
  // info 任务 ID
  taskId: string;
  // info 作业类型
  type: string;
  // info 作业输入
  input: AgentTaskInput;
  // info 调度配置
  schedule: ScheduleConfig;
  // info 是否启用
  enabled: boolean;
  // info 连续失败次数
  consecutiveFailures: number;
  // info 上次执行时间（毫秒时间戳）
  lastRunAtMs: number | null;
  // info 上次执行状态
  lastStatus: string | null;
  // info 上次执行错误
  lastError: string | null;
  // info 下次执行时间（毫秒时间戳）
  nextRunAtMs: number | null;
  // info 创建时间（毫秒时间戳）
  createdAtMs: number;
}

// info 内部调度任务
interface ScheduledTask {
  // info 任务 ID
  taskId: string;
  // info 作业类型
  type: string;
  // info 作业输入
  input: AgentTaskInput;
  // info 调度配置
  schedule: ScheduleConfig;
  // info 是否启用
  enabled: boolean;
  // info 定时器引用
  timer: NodeJS.Timeout | null;
  // info 连续失败次数
  consecutiveFailures: number;
  // info 上次执行时间（毫秒时间戳）
  lastRunAtMs: number | null;
  // info 上次执行状态
  lastStatus: string | null;
  // info 上次执行错误
  lastError: string | null;
  // info 下次执行时间（毫秒时间戳）
  nextRunAtMs: number | null;
  // info 创建时间（毫秒时间戳）
  createdAtMs: number;
}

// info 运行中作业
interface RunningJob {
  // info 作业 ID
  jobId: string;
  // info 关联的任务 ID（无调度时为 null）
  taskId: string | null;
  // info 调度 ID（与 taskId 相同，保留用于熔断器）
  scheduleId: string | null;
  // info 作业类型
  type: string;
  // info 作业输入
  input: unknown;
  // info 当前状态
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  // info 取消控制器
  abortController: AbortController;
  // info 开始时间（毫秒时间戳）
  startedAtMs: number;
  // info 结束时间（毫秒时间戳）
  settledAtMs: number | null;
  // info 作业输出
  output: unknown;
  // info 错误信息
  error: { message: string } | null;
  // info 尝试次数
  attempt: number;
}

// info 终止作业历史记录上限
const TERMINAL_HISTORY_LIMIT = 100;

// info 生成唯一 ID
function generateId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// info AgentJobsService - Agent 定时任务服务
export class AgentJobsService {
  // info 已注册的作业处理器
  private handlers = new Map<string, JobHandler>();

  // info 调度任务表
  private tasks = new Map<string, ScheduledTask>();

  // info 运行中作业表
  private jobs = new Map<string, RunningJob>();

  // info 终止作业历史（按时间倒序）
  private terminalHistory: RunningJob[] = [];

  // info 是否已初始化
  private initialized = false;

  // info 初始化 - 注册默认处理器和服务访问器
  init(): void {
    if (this.initialized) return;

    // info 注册 agent.task 默认处理器
    this.registerJobHandler('agent.task', agentTaskJobHandler);

    // info 注册服务访问器供处理器调用
    setServiceAccessor(() => ({
      listRecentTerminalByScheduleId: (
        scheduleId: string,
        window: number,
      ): Array<{ status: JobTerminalStatus }> => {
        return this.listRecentTerminalByScheduleId(scheduleId, window);
      },
      pauseSchedule: (scheduleId: string): void => {
        this.pauseSchedule(scheduleId);
      },
    }));

    this.initialized = true;
    logger.info('[AgentJobsService] 初始化完成');
  }

  // info 注册作业处理器
  // info 泛型方法，接受任意类型的处理器，内部擦除类型存储
  registerJobHandler<TInput>(type: string, handler: JobHandler<TInput>): void {
    this.handlers.set(type, handler as unknown as JobHandler);
    logger.info('[AgentJobsService] 注册作业处理器', { type });
  }

  // info 立即触发任务 - 返回是否成功触发
  async triggerTask(taskId: string): Promise<boolean> {
    const task = this.tasks.get(taskId);
    if (!task) {
      logger.warn('[AgentJobsService] 触发失败：任务不存在', { taskId });
      return false;
    }

    // info 禁用的任务不触发
    if (!task.enabled) {
      logger.warn('[AgentJobsService] 触发失败：任务已禁用', { taskId });
      return false;
    }

    // info 异步执行，不阻塞调用者
    this.executeJob(taskId, task).catch((err) => {
      logger.error('[AgentJobsService] 触发执行异常', {
        taskId,
        error: err instanceof Error ? err.message : String(err),
      });
    });

    return true;
  }

  // info 调度定时任务 - 返回任务 ID
  scheduleTask(input: ScheduleTaskInput): string {
    const taskId = input.taskId ?? generateId('task');

    // info 任务 ID 已存在时拒绝
    if (this.tasks.has(taskId)) {
      throw new Error(`任务 ID 已存在: ${taskId}`);
    }

    // info 校验调度配置
    this.validateSchedule(input.schedule);

    const now = Date.now();
    const task: ScheduledTask = {
      taskId,
      type: input.type,
      input: input.input,
      schedule: input.schedule,
      enabled: input.enabled ?? true,
      timer: null,
      consecutiveFailures: 0,
      lastRunAtMs: null,
      lastStatus: null,
      lastError: null,
      nextRunAtMs: null,
      createdAtMs: now,
    };

    this.tasks.set(taskId, task);

    // info 启用的任务设置定时器
    if (task.enabled) {
      this.setupTimer(task);
    }

    logger.info('[AgentJobsService] 调度任务成功', {
      taskId,
      type: input.type,
      schedule: input.schedule,
    });

    return taskId;
  }

  // info 取消任务 - 返回是否成功取消
  cancelTask(taskId: string): boolean {
    const task = this.tasks.get(taskId);
    if (!task) {
      return false;
    }

    // info 清除定时器
    if (task.timer) {
      clearTimeout(task.timer);
      task.timer = null;
    }

    this.tasks.delete(taskId);
    logger.info('[AgentJobsService] 取消任务成功', { taskId });
    return true;
  }

  // info 列出所有任务
  listTasks(): ScheduledTaskInfo[] {
    return Array.from(this.tasks.values()).map((task) => ({
      taskId: task.taskId,
      type: task.type,
      input: task.input,
      schedule: task.schedule,
      enabled: task.enabled,
      consecutiveFailures: task.consecutiveFailures,
      lastRunAtMs: task.lastRunAtMs,
      lastStatus: task.lastStatus,
      lastError: task.lastError,
      nextRunAtMs: task.nextRunAtMs,
      createdAtMs: task.createdAtMs,
    }));
  }

  // info 暂停调度 - 供熔断器调用
  pauseSchedule(scheduleId: string): void {
    const task = this.tasks.get(scheduleId);
    if (!task) return;

    task.enabled = false;
    if (task.timer) {
      clearTimeout(task.timer);
      task.timer = null;
    }
    task.nextRunAtMs = null;

    logger.warn('[AgentJobsService] 调度已暂停', { scheduleId });
  }

  // info 获取调度任务（内部使用）
  getTask(taskId: string): ScheduledTask | undefined {
    return this.tasks.get(taskId);
  }

  // info 查询调度最近终止的作业记录（内部使用，供熔断器调用）
  listRecentTerminalByScheduleId(
    scheduleId: string,
    window: number,
  ): Array<{ status: JobTerminalStatus }> {
    // info 按时间倒序筛选属于该调度的终止作业
    const recent = this.terminalHistory
      .filter((j) => j.scheduleId === scheduleId)
      .slice(0, window);

    return recent.map((j) => ({
      status: j.status as JobTerminalStatus,
    }));
  }

  // info 校验调度配置
  private validateSchedule(schedule: ScheduleConfig): void {
    if (schedule.kind === 'interval') {
      if (
        typeof schedule.everyMs !== 'number' ||
        schedule.everyMs <= 0 ||
        !Number.isFinite(schedule.everyMs)
      ) {
        throw new Error('interval 调度需要有效的 everyMs 正数');
      }
    } else if (schedule.kind === 'once') {
      if (
        typeof schedule.atMs !== 'number' ||
        !Number.isFinite(schedule.atMs)
      ) {
        throw new Error('once 调度需要有效的 atMs 时间戳');
      }
    } else {
      throw new Error(`不支持的调度类型: ${String(schedule.kind)}`);
    }
  }

  // info 设置定时器
  private setupTimer(task: ScheduledTask): void {
    const now = Date.now();

    if (task.schedule.kind === 'interval') {
      // info 间隔调度
      const delay = task.schedule.everyMs!;
      task.nextRunAtMs = now + delay;

      task.timer = setTimeout(() => {
        // info 异步执行，不阻塞定时器回调
        this.executeJob(task.taskId, task).catch((err) => {
          logger.error('[AgentJobsService] 间隔调度执行异常', {
            taskId: task.taskId,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      }, delay);
    } else if (task.schedule.kind === 'once') {
      // info 单次调度
      const delay = task.schedule.atMs! - now;

      if (delay <= 0) {
        // info 已过期，立即执行
        task.nextRunAtMs = now;
        this.executeJob(task.taskId, task).catch((err) => {
          logger.error('[AgentJobsService] 单次调度执行异常', {
            taskId: task.taskId,
            error: err instanceof Error ? err.message : String(err),
          });
        });
      } else {
        task.nextRunAtMs = task.schedule.atMs!;
        task.timer = setTimeout(() => {
          // info 异步执行，执行后自动清除
          this.executeJob(task.taskId, task).catch((err) => {
            logger.error('[AgentJobsService] 单次调度执行异常', {
              taskId: task.taskId,
              error: err instanceof Error ? err.message : String(err),
            });
          });
        }, delay);
      }
    }
  }

  // info 重新设置间隔调度的定时器（执行完成后调用）
  private rescheduleInterval(task: ScheduledTask): void {
    if (!task.enabled || task.schedule.kind !== 'interval') return;

    const delay = task.schedule.everyMs!;
    task.nextRunAtMs = Date.now() + delay;

    task.timer = setTimeout(() => {
      this.executeJob(task.taskId, task).catch((err) => {
        logger.error('[AgentJobsService] 重新调度执行异常', {
          taskId: task.taskId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }, delay);
  }

  // info 执行作业
  private async executeJob(
    taskId: string,
    task: ScheduledTask,
  ): Promise<void> {
    // info 获取处理器
    const handler = this.handlers.get(task.type);
    if (!handler) {
      logger.error('[AgentJobsService] 未找到作业处理器', { type: task.type });
      return;
    }

    // info 生成作业 ID
    const jobId = generateId('job');
    const abortController = new AbortController();

    // info 创建运行中作业
    const job: RunningJob = {
      jobId,
      taskId,
      scheduleId: taskId,
      type: task.type,
      input: task.input,
      status: 'running',
      abortController,
      startedAtMs: Date.now(),
      settledAtMs: null,
      output: null,
      error: null,
      attempt: 1,
    };

    this.jobs.set(jobId, job);

    // info 更新任务状态
    task.lastRunAtMs = Date.now();
    task.timer = null;

    logger.info('[AgentJobsService] 开始执行作业', {
      jobId,
      taskId,
      type: task.type,
    });

    // info 构建作业上下文
    const ctx = {
      jobId,
      input: task.input,
      attempt: 1,
      signal: abortController.signal,
    };

    try {
      // info 调用处理器执行
      const output = await handler.execute(ctx);

      // info 标记完成
      job.status = 'completed';
      job.output = output;
      job.settledAtMs = Date.now();
      task.lastStatus = 'completed';
      task.lastError = null;
      task.consecutiveFailures = 0;

      logger.info('[AgentJobsService] 作业执行成功', {
        jobId,
        taskId,
        durationMs: job.settledAtMs - job.startedAtMs,
      });
    } catch (err) {
      // info 取消信号触发时标记为取消
      if (abortController.signal.aborted) {
        job.status = 'cancelled';
        task.lastStatus = 'cancelled';
      } else {
        job.status = 'failed';
        task.lastStatus = 'failed';
      }

      const errorMessage = err instanceof Error ? err.message : String(err);
      job.error = { message: errorMessage };
      job.settledAtMs = Date.now();
      task.lastError = errorMessage;
      task.consecutiveFailures++;

      logger.error('[AgentJobsService] 作业执行失败', {
        jobId,
        taskId,
        status: job.status,
        error: errorMessage,
        consecutiveFailures: task.consecutiveFailures,
      });
    } finally {
      // info 从运行中移除
      this.jobs.delete(jobId);

      // info 添加到终止历史
      this.addToTerminalHistory(job);

      // info 调用 onSettled 回调
      if (handler.onSettled) {
        const event: JobSettledEvent = {
          jobId: job.jobId,
          type: job.type,
          scheduleId: job.scheduleId,
          status: job.status as JobTerminalStatus,
          input: job.input,
          output: job.output,
          error: job.error,
          attempt: job.attempt,
        };

        try {
          await handler.onSettled(event);
        } catch (settledErr) {
          logger.error('[AgentJobsService] onSettled 回调异常', {
            jobId: job.jobId,
            error: settledErr instanceof Error ? settledErr.message : String(settledErr),
          });
        }
      }

      // info 间隔调度重新设置定时器
      if (task.enabled && task.schedule.kind === 'interval') {
        this.rescheduleInterval(task);
      } else if (task.schedule.kind === 'once') {
        // info 单次调度执行后自动移除
        this.tasks.delete(taskId);
      }
    }
  }

  // info 添加到终止历史
  private addToTerminalHistory(job: RunningJob): void {
    this.terminalHistory.unshift(job);

    // info 超过上限时裁剪
    if (this.terminalHistory.length > TERMINAL_HISTORY_LIMIT) {
      this.terminalHistory = this.terminalHistory.slice(0, TERMINAL_HISTORY_LIMIT);
    }
  }

  // info 销毁 - 清理所有定时器和作业
  dispose(): void {
    // info 清除所有定时器
    for (const task of this.tasks.values()) {
      if (task.timer) {
        clearTimeout(task.timer);
        task.timer = null;
      }
    }

    // info 中止所有运行中作业
    for (const job of this.jobs.values()) {
      job.abortController.abort();
    }

    this.tasks.clear();
    this.jobs.clear();
    this.terminalHistory = [];
    this.initialized = false;

    logger.info('[AgentJobsService] 已销毁');
  }
}

// info 全局单例
export const agentJobsService = new AgentJobsService();
