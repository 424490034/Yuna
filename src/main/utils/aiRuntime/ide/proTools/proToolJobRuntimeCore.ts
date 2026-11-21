/**
 * proToolJobRuntimeCore — 专业工具任务运行时
 *
 * 负责队列、并发、取消与适配器执行；
 * 任务存储与有界历史由 proToolJobStoreCore 承担。
 */

import {
  createProToolAdapter,
  type ProToolAdapter,
  type ProToolAdapterId,
} from './proToolAdaptersCore';
import { ProToolRunner } from './proToolRunnerCore';
import type { ProToolPolicy } from './proToolPolicyCore';
import type { ProToolRegistry } from './proToolRegistryCore';
import {
  PRO_TOOL_JOB_DEFAULT_MAX_CONCURRENT,
  PRO_TOOL_JOB_DEFAULT_MAX_HISTORY,
  type ProToolJobListFilter,
  type ProToolJobRequest,
  type ProToolJobServiceOptions,
  type ProToolJobSnapshot,
} from './proToolJobServiceTypes';
import {
  cloneJobSnapshot,
  createCancelledOutcome,
  createFailedOutcome,
  mapAdapterOutcome,
  normalizeJobLimit,
  prepareProToolJob,
} from './proToolJobServiceSupport';
import { ProToolJobStore, type ProToolJobEntry } from './proToolJobStoreCore';

/** 专业工具任务运行时 */
export class ProToolJobRuntime {
  /** 工具注册表 */
  private readonly registry: ProToolRegistry;
  /** 调用策略 */
  private readonly policy: ProToolPolicy;
  /** 基础环境变量 */
  private readonly env: Readonly<Record<string, string | undefined>> | undefined;
  /** 共享运行器 */
  private readonly runner: ProToolRunner;
  /** 任务并发上限 */
  private readonly maxConcurrent: number;
  /** 任务存储 */
  private readonly store: ProToolJobStore;
  /** 等待调度的任务标识 */
  private readonly queue: string[] = [];
  /** 按工具缓存的适配器 */
  private readonly adapters = new Map<ProToolAdapterId, ProToolAdapter>();
  /** 当前运行中的任务数 */
  private activeJobs = 0;
  /** 是否已调度下一次出队 */
  private pumpScheduled = false;
  /** 是否已关闭 */
  private disposed = false;

  /** 创建任务运行时 */
  constructor(options: ProToolJobServiceOptions) {
    this.registry = options.registry;
    this.policy = options.policy ?? { enabled: true };
    this.env = options.env;
    this.maxConcurrent = normalizeJobLimit(options.maxConcurrent, PRO_TOOL_JOB_DEFAULT_MAX_CONCURRENT);
    const maxHistory = normalizeJobLimit(options.maxHistory, PRO_TOOL_JOB_DEFAULT_MAX_HISTORY);
    this.store = new ProToolJobStore(maxHistory);
    this.runner = options.runner ?? new ProToolRunner({ maxConcurrent: this.maxConcurrent });
  }

  /** 当前运行中的任务数 */
  get activeCount(): number {
    return this.activeJobs;
  }

  /** 当前排队任务数 */
  get queuedCount(): number {
    return this.queue.length;
  }

  /** 当前保留的任务总数 */
  get size(): number {
    return this.store.size;
  }

  /** 提交任务：守卫失败直接终态，否则入队等待调度 */
  add(request: ProToolJobRequest): ProToolJobSnapshot {
    if (this.disposed) {
      throw new Error('专业工具任务服务已关闭');
    }
    const preparation = prepareProToolJob({ registry: this.registry, policy: this.policy, request });
    const entry = this.store.createEntry(request, preparation);
    this.store.add(entry);
    if (!preparation.accepted) {
      this.store.settle(entry, { status: 'rejected', result: null, failure: preparation.failure });
      return cloneJobSnapshot(entry.snapshot);
    }
    this.queue.push(entry.snapshot.id);
    this.schedulePump();
    return cloneJobSnapshot(entry.snapshot);
  }

  /** 取消任务：排队任务立即终态，运行任务中止后等待结算 */
  async cancel(jobId: string): Promise<ProToolJobSnapshot | null> {
    const entry = this.store.get(jobId);
    if (!entry) {
      return null;
    }
    if (entry.settled) {
      return cloneJobSnapshot(entry.snapshot);
    }
    if (entry.snapshot.status === 'queued') {
      const index = this.queue.indexOf(jobId);
      if (index >= 0) {
        this.queue.splice(index, 1);
      }
      this.store.settle(entry, createCancelledOutcome('任务在排队阶段被取消'));
      return cloneJobSnapshot(entry.snapshot);
    }
    entry.controller.abort();
    return entry.completion;
  }

  /** 查询单个任务快照 */
  status(jobId: string): ProToolJobSnapshot | null {
    return this.store.status(jobId);
  }

  /** 按提交时间倒序列出任务 */
  list(filter?: ProToolJobListFilter): ProToolJobSnapshot[] {
    return this.store.list(filter);
  }

  /** 等待任务进入终态；任务已淘汰时返回 null */
  wait(jobId: string): Promise<ProToolJobSnapshot | null> {
    return this.store.wait(jobId);
  }

  /** 关闭运行时：取消全部未终态任务并清空内部状态 */
  async dispose(): Promise<void> {
    this.disposed = true;
    this.queue.length = 0;
    const pending = this.store.entries().filter((entry) => !entry.settled);
    for (const entry of pending) {
      if (entry.snapshot.status === 'queued') {
        this.store.settle(entry, createCancelledOutcome('任务服务关闭，排队任务已取消'));
      } else {
        entry.controller.abort();
      }
    }
    await Promise.all(pending.map((entry) => entry.completion));
    this.store.clear();
    this.adapters.clear();
  }

  /** 调度一次出队（合并同一轮提交） */
  private schedulePump(): void {
    if (this.pumpScheduled || this.disposed) {
      return;
    }
    this.pumpScheduled = true;
    queueMicrotask(() => {
      this.pumpScheduled = false;
      this.pump();
    });
  }

  /** 按并发上限启动排队任务 */
  private pump(): void {
    while (!this.disposed && this.activeJobs < this.maxConcurrent && this.queue.length > 0) {
      const jobId = this.queue.shift();
      if (!jobId) {
        return;
      }
      const entry = this.store.get(jobId);
      if (!entry || entry.settled || !entry.request) {
        continue;
      }
      this.activeJobs += 1;
      entry.snapshot.status = 'running';
      entry.snapshot.startedAt = Date.now();
      void this.execute(entry).finally(() => {
        this.activeJobs -= 1;
        this.schedulePump();
      });
    }
  }

  /** 通过适配器启动真实进程并结算任务 */
  private async execute(entry: ProToolJobEntry): Promise<void> {
    const request = entry.request;
    if (!request) {
      this.store.settle(entry, createCancelledOutcome('任务缺少可执行请求'));
      return;
    }
    try {
      const result = await this.getAdapter(entry.snapshot.tool).run({
        args: request.args,
        cwd: request.cwd ?? undefined,
        env: request.env,
        timeoutMs: entry.snapshot.timeoutMs,
        maxOutputBytes: entry.snapshot.maxOutputBytes,
        network: request.network,
        writePaths: request.writePaths,
        signal: entry.controller.signal,
      });
      this.store.settle(entry, mapAdapterOutcome(result));
    } catch (error) {
      this.store.settle(
        entry,
        createFailedOutcome('failed', error instanceof Error ? error.message : String(error)),
      );
    }
  }

  /** 获取或创建指定工具的适配器 */
  private getAdapter(tool: ProToolAdapterId): ProToolAdapter {
    const existing = this.adapters.get(tool);
    if (existing) {
      return existing;
    }
    const created = createProToolAdapter(tool, {
      registry: this.registry,
      policy: this.policy,
      runner: this.runner,
      env: this.env,
    });
    this.adapters.set(tool, created);
    return created;
  }
}
