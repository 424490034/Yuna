/**
 * scheduledPromptService — 通用定时提示服务
 *
 * 提供新增/列表/取消与调度 tick；tick 由既有调度器心跳统一驱动，
 * 忙时按固定退避顺延，投递结果落库并通知。
 */

import { v4 as uuidV4 } from 'uuid';
import {
  applyScheduledPromptResult,
  applyScheduledPromptRetry,
  cancelScheduledPrompt,
  evaluateScheduledPromptDue,
  listScheduledPrompts,
  parseScheduledWhen,
} from './scheduledPromptCore';
import { SCHEDULED_PROMPT_TEXT_MAX } from './scheduledPromptConstants';
import { executeScheduledPrompt } from './scheduledPromptExecutor';
import {
  createDefaultScheduledPromptDeps,
  type ScheduledPromptServiceDeps,
} from './scheduledPromptServiceDeps';
import type {
  ScheduledPromptAddInput,
  ScheduledPromptTask,
  ScheduledPromptView,
} from './scheduledPromptTypes';

/** 定时提示调度服务 */
export class ScheduledPromptService {
  /** 合并后的依赖 */
  private readonly deps: ScheduledPromptServiceDeps;
  /** 正在投递的任务集合 */
  private readonly running = new Set<string>();
  /** 是否已有投递占用线程（忙时退避依据） */
  private delivering = false;

  constructor(deps: Partial<ScheduledPromptServiceDeps> = {}) {
    this.deps = { ...createDefaultScheduledPromptDeps(), ...deps };
  }

  /** 单次到期扫描（由既有调度器心跳调用） */
  async tick(now: number = this.deps.now()): Promise<void> {
    const tasks = await this.deps.store.list();
    for (const task of tasks) {
      if (this.running.has(task.id)) {
        continue;
      }
      const decision = evaluateScheduledPromptDue(task, now, this.delivering);
      if (decision.action === 'retry') {
        await this.deps.store.upsert(applyScheduledPromptRetry(task, now));
        continue;
      }
      if (decision.action === 'deliver') {
        this.launch(task);
      }
    }
  }

  /** 新增定时提示 */
  async addPrompt(input: ScheduledPromptAddInput): Promise<ScheduledPromptView> {
    const prompt = input.prompt.trim();
    if (!prompt) {
      throw new Error('提示词不能为空');
    }
    if (prompt.length > SCHEDULED_PROMPT_TEXT_MAX) {
      throw new Error(`提示词不能超过 ${SCHEDULED_PROMPT_TEXT_MAX} 个字符`);
    }
    const now = this.deps.now();
    const usage = await this.deps.readUsageSnapshot();
    const parsed = parseScheduledWhen({
      when: input.when,
      now,
      usage,
    });
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    const task: ScheduledPromptTask = {
      id: `spr.${uuidV4()}`,
      kind: 'prompt',
      prompt,
      source: parsed.source,
      expression: input.when.trim(),
      dueAt: parsed.dueAt,
      status: 'pending',
      threadId: null,
      attemptCount: 0,
      lastAttemptAt: null,
      lastError: null,
      deliveredAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.deps.store.upsert(task);
    return this.toView(task, now);
  }

  /** 列出待执行定时提示 */
  async listPrompts(): Promise<ScheduledPromptView[]> {
    const now = this.deps.now();
    return listScheduledPrompts(await this.deps.store.list(), now);
  }

  /** 取消待执行定时提示 */
  async cancelPrompt(id: string): Promise<ScheduledPromptView> {
    const task = await this.deps.store.getById(id);
    if (!task) {
      throw new Error('定时提示不存在');
    }
    if (task.status !== 'pending') {
      throw new Error('定时提示已结束，无法取消');
    }
    const now = this.deps.now();
    const next = cancelScheduledPrompt(task, now);
    await this.deps.store.upsert(next);
    return this.toView(next, now);
  }

  /** 派生列表视图 */
  private toView(
    task: ScheduledPromptTask,
    now: number,
  ): ScheduledPromptView {
    return { ...task, remainingMs: Math.max(0, task.dueAt - now) };
  }

  /** 异步启动投递并登记运行态 */
  private launch(task: ScheduledPromptTask): void {
    this.running.add(task.id);
    this.delivering = true;
    void this.runOne(task);
  }

  /** 执行单次投递并落库 */
  private async runOne(task: ScheduledPromptTask): Promise<void> {
    let threadId = task.threadId;
    try {
      const result = await executeScheduledPrompt({ deps: this.deps, task });
      threadId = result.threadId;
      const current = await this.deps.store.getById(task.id);
      if (!current || current.status !== 'pending') {
        return;
      }
      const next = applyScheduledPromptResult({
        task: current,
        ok: result.ok,
        error: result.error ?? null,
        now: this.deps.now(),
        threadId,
      });
      await this.deps.store.upsert(next);
      this.notifyResult(next);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const current = await this.deps.store.getById(task.id);
      if (!current || current.status !== 'pending') {
        return;
      }
      const next = applyScheduledPromptResult({
        task: current,
        ok: false,
        error: message,
        now: this.deps.now(),
        threadId,
      });
      await this.deps.store.upsert(next);
      this.notifyResult(next);
    } finally {
      this.running.delete(task.id);
      this.delivering = false;
    }
  }

  /** 发送完成/失败桌面通知 */
  private notifyResult(task: ScheduledPromptTask): void {
    const threadId = task.threadId;
    const onClick =
      threadId !== null
        ? () => {
            void this.deps.focusThread(threadId);
          }
        : undefined;
    this.deps.notify({
      title: '定时提示',
      body:
        task.status === 'delivered'
          ? `「${task.expression}」定时提示已执行`
          : `定时提示执行失败：${task.lastError ?? '未知错误'}`,
      ...(onClick ? { onClick } : {}),
    });
  }
}

/** 默认单例 */
export const scheduledPromptService = new ScheduledPromptService();
