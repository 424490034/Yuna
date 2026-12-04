/**
 * IdeSchedulerService — 自主任务调度服务
 *
 * 30s 心跳加载任务表，按每日时刻与每日上限触发；
 * 单任务执行编排见 schedulerTaskExecutor。
 */

import { evaluateTaskDue } from './schedulerCore';
import {
  buildTaskFromInput,
  buildTaskView,
  validateTaskInput,
} from './schedulerServiceCore';
import {
  createDefaultSchedulerDeps,
  type SchedulerServiceDeps,
} from './schedulerServiceDeps';
import { SCHEDULER_TICK_INTERVAL_MS } from './schedulerConstants';
import { scheduledPromptService } from './scheduledPromptService';
import { executeSchedulerTask } from './schedulerTaskExecutor';
import type {
  SchedulerPushTargetOption,
  SchedulerTask,
  SchedulerTaskSaveInput,
  SchedulerTaskView,
} from './schedulerTypes';

export {
  REPORT_THREAD_TITLE,
  SCHEDULER_SANDBOX_DIR,
  SCHEDULER_TICK_INTERVAL_MS,
  SCHEDULER_WIN_ID,
} from './schedulerConstants';

/** 定时提示调度最小接口（统一由既有心跳驱动） */
export interface ScheduledPromptTickLike {
  /** 到期扫描 */
  tick: (now: number) => Promise<void>;
}

/** 自主任务调度服务 */
export class IdeSchedulerService {
  /** 合并后的依赖 */
  private readonly deps: SchedulerServiceDeps;
  /** 定时提示调度器（可为空，便于单测隔离） */
  private readonly promptScheduler: ScheduledPromptTickLike | null;
  /** 心跳句柄 */
  private timerHandle: unknown = null;
  /** 心跳互斥 */
  private ticking = false;
  /** 运行中任务集合 */
  private readonly running = new Set<string>();
  /** 是否已启动 */
  private started = false;

  constructor(
    deps: Partial<SchedulerServiceDeps> = {},
    promptScheduler: ScheduledPromptTickLike | null = null,
  ) {
    this.deps = { ...createDefaultSchedulerDeps(), ...deps };
    this.promptScheduler = promptScheduler;
  }

  /** 启动心跳并立即执行一次（补跑） */
  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;
    this.timerHandle = this.deps.setInterval(() => {
      void this.tick().catch(() => undefined);
    }, SCHEDULER_TICK_INTERVAL_MS);
    await this.tick();
  }

  /** 停止心跳 */
  stop(): void {
    this.started = false;
    if (this.timerHandle !== null) {
      this.deps.clearInterval(this.timerHandle);
      this.timerHandle = null;
    }
  }

  /** 单次到点扫描 */
  async tick(now: number = this.deps.now()): Promise<void> {
    if (this.ticking) {
      return;
    }
    this.ticking = true;
    try {
      const tasks = await this.deps.store.list();
      for (const task of tasks) {
        if (this.running.has(task.id)) {
          continue;
        }
        const decision = evaluateTaskDue(task, now);
        if (decision.run) {
          this.launch(task, now, decision.occurrence);
        }
      }
      // info 通用定时提示复用同一心跳统一扫描，避免双调度器并发
      if (this.promptScheduler) {
        await this.promptScheduler.tick(now).catch(() => undefined);
      }
    } finally {
      this.ticking = false;
    }
  }

  /** 异步启动任务并登记运行态 */
  private launch(task: SchedulerTask, now: number, occurrence: number | null): void {
    this.running.add(task.id);
    void executeSchedulerTask({
      deps: this.deps,
      task,
      now,
      occurrence,
    })
      .catch(() => undefined)
      .finally(() => {
        this.running.delete(task.id);
      });
  }

  /** 手动立即执行 */
  async runNow(id: string): Promise<{ ok: boolean; error?: string }> {
    const task = await this.deps.store.getById(id);
    if (!task) {
      return { ok: false, error: '任务不存在' };
    }
    if (!task.enabled) {
      return { ok: false, error: '任务已停用' };
    }
    if (this.running.has(id)) {
      return { ok: false, error: '任务正在运行' };
    }
    this.launch(task, this.deps.now(), null);
    return { ok: true };
  }

  /** 任务列表视图 */
  async listTasks(): Promise<SchedulerTaskView[]> {
    const now = this.deps.now();
    const tasks = await this.deps.store.list();
    return tasks.map((task) =>
      buildTaskView(task, now, this.running.has(task.id)),
    );
  }

  /** 可选推送目标 */
  async listTargets(): Promise<SchedulerPushTargetOption[]> {
    return this.deps.listTargets();
  }

  /** 新建或更新任务 */
  async saveTask(input: SchedulerTaskSaveInput): Promise<SchedulerTask> {
    const validation = validateTaskInput(input);
    if (!validation.ok) {
      throw new Error(validation.error);
    }
    const existing = input.id ? await this.deps.store.getById(input.id) : null;
    if (input.id && !existing) {
      throw new Error('任务不存在');
    }
    const task = buildTaskFromInput({
      input,
      existing,
      value: validation.value,
      now: this.deps.now(),
    });
    await this.deps.store.upsert(task);
    return task;
  }

  /** 删除任务（运行中拒绝，避免记账复活已删除任务） */
  async deleteTask(id: string): Promise<void> {
    if (this.running.has(id)) {
      throw new Error('任务正在运行，请稍后再删除');
    }
    await this.deps.store.remove(id);
  }

  /** 启停任务 */
  async setEnabled(id: string, enabled: boolean): Promise<SchedulerTask> {
    const task = await this.deps.store.getById(id);
    if (!task) {
      throw new Error('任务不存在');
    }
    const next: SchedulerTask = { ...task, enabled, updatedAt: this.deps.now() };
    await this.deps.store.upsert(next);
    return next;
  }
}

/** 默认单例（统一心跳同时驱动日报与定时提示） */
export const ideSchedulerService = new IdeSchedulerService(
  {},
  scheduledPromptService,
);
