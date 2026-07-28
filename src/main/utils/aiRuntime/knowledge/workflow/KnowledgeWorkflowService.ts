// info 知识库工作流服务
// info 协调 add/delete/reindex 等操作，将任务分解为适当的 Job 类型并调度执行

import { KnowledgeLockManager } from './KnowledgeLockManager';
import {
  WorkflowJobType,
  type WorkflowJob,
  type WorkflowJobHandler,
  type WorkflowJobResult,
  type WorkflowExecutionContext,
  type WorkflowEventListener,
  type WorkflowEvent,
  buildIdempotencyKey,
} from './types';
import { getHandlerFactory } from './handlers/types';

// info 默认工作流配置
interface WorkflowConfig {
  maxConcurrentJobs: number;
  defaultPollIntervalMs: number;
  eventBufferSize: number;
}

const DEFAULT_CONFIG: WorkflowConfig = {
  maxConcurrentJobs: 50,
  defaultPollIntervalMs: 5000,
  eventBufferSize: 100,
};

export class KnowledgeWorkflowService {
  private readonly lockManager: KnowledgeLockManager;
  private readonly handlers = new Map<string, WorkflowJobHandler>();
  private readonly jobs = new Map<string, WorkflowJob>();
  private readonly activeJobs = new Set<string>();
  private readonly listeners = new Set<WorkflowEventListener>();
  private readonly config: WorkflowConfig;
  private readonly pendingJobs: Array<{ job: WorkflowJob; enqueueTime: number }> = [];
  private processing = false;
  private nextId = 1;

  constructor(config?: Partial<WorkflowConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.lockManager = new KnowledgeLockManager();
    this.registerDefaultHandlers();
  }

  // info 注册默认处理器
  private registerDefaultHandlers(): void {
    // info 从工厂注册表加载所有处理器
    const types = ['knowledge.prepare-root', 'knowledge.index-documents',
      'knowledge.check-file-processing', 'knowledge.delete-subtree', 'knowledge.reindex-subtree'];
    for (const type of types) {
      const factory = getHandlerFactory(type);
      if (factory) {
        const handler = factory();
        this.handlers.set(handler.type, handler);
      }
    }
  }

  // info 注册处理器
  registerHandler(handler: WorkflowJobHandler): void {
    this.handlers.set(handler.type, handler);
  }

  // info 注册事件监听器
  addEventListener(listener: WorkflowEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  // info 触发事件
  private emit(event: Omit<WorkflowEvent, 'timestamp'>): void {
    const fullEvent: WorkflowEvent = { ...event, timestamp: Date.now() };
    for (const listener of this.listeners) {
      try {
        listener(fullEvent);
      } catch {
        // info 忽略监听器错误
      }
    }
  }

  // info 创建作业
  private createJob(
    type: WorkflowJobType,
    baseId: string,
    itemId: string,
    payload: Record<string, unknown> = {},
    options?: { parentJobId?: string; idempotencyKey?: string; scheduledAt?: number },
  ): WorkflowJob {
    const handler = this.handlers.get(type);
    const id = `job-${this.nextId++}-${Date.now()}`;
    const idempotencyKey = options?.idempotencyKey || buildIdempotencyKey(baseId, itemId);

    const job: WorkflowJob = {
      id,
      type,
      status: 'pending',
      baseId,
      itemId,
      parentJobId: options?.parentJobId,
      idempotencyKey,
      payload,
      progress: 0,
      retryCount: 0,
      maxRetries: handler?.maxRetries ?? 3,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      scheduledAt: options?.scheduledAt,
    };

    return job;
  }

  // info 入队作业
  enqueue(
    type: WorkflowJobType,
    baseId: string,
    itemId: string,
    payload?: Record<string, unknown>,
    options?: { parentJobId?: string; idempotencyKey?: string; scheduledAt?: number },
  ): string {
    // info 检查幂等性
    const idempotencyKey = options?.idempotencyKey || buildIdempotencyKey(baseId, itemId);
    for (const [, job] of this.jobs) {
      if (
        job.idempotencyKey === idempotencyKey &&
        (job.status === 'pending' || job.status === 'running' || job.status === 'delayed')
      ) {
        return job.id;
      }
    }

    const job = this.createJob(type, baseId, itemId, payload, { ...options, idempotencyKey });
    this.jobs.set(job.id, job);

    if (job.scheduledAt && job.scheduledAt > Date.now()) {
      job.status = 'delayed';
      // info 延迟作业稍后调度
      setTimeout(() => {
        job.status = 'pending';
        this.pendingJobs.push({ job, enqueueTime: Date.now() });
        this.processQueue();
      }, job.scheduledAt - Date.now());
    } else {
      this.pendingJobs.push({ job, enqueueTime: Date.now() });
    }

    this.emit({ type: 'job:created', jobId: job.id, jobType: type, baseId, itemId });
    this.processQueue();
    return job.id;
  }

  // info 处理队列
  private async processQueue(): Promise<void> {
    if (this.processing) return;
    this.processing = true;

    try {
      while (this.pendingJobs.length > 0 && this.activeJobs.size < this.config.maxConcurrentJobs) {
        const entry = this.pendingJobs.shift();
        if (!entry) continue;

        const job = entry.job;
        if (job.status === 'cancelled') continue;

        const handler = this.handlers.get(job.type);
        if (!handler) {
          job.status = 'failed';
          job.error = `No handler registered for job type: ${job.type}`;
          this.emit({ type: 'job:failed', jobId: job.id, jobType: job.type, baseId: job.baseId, itemId: job.itemId, error: job.error });
          continue;
        }

        this.executeJob(job, handler);
      }
    } finally {
      this.processing = false;
    }
  }

  // info 执行作业
  private async executeJob(job: WorkflowJob, handler: WorkflowJobHandler): Promise<void> {
    job.status = 'running';
    job.updatedAt = Date.now();
    this.activeJobs.add(job.id);
    this.emit({ type: 'job:started', jobId: job.id, jobType: job.type, baseId: job.baseId, itemId: job.itemId });

    let result: WorkflowJobResult;
    try {
      // info 创建执行上下文
      const context: WorkflowExecutionContext = {
        reportProgress: (progress: number, detail?: string) => {
          job.progress = progress;
          job.detail = detail;
          job.updatedAt = Date.now();
          this.emit({
            type: 'job:progress', jobId: job.id, jobType: job.type,
            baseId: job.baseId, itemId: job.itemId, progress, detail,
          });
        },
        acquireLock: async (baseId: string) => {
          return this.lockManager.withBaseMutationLock(baseId, async () => {
            return () => {}; // release 由 lockManager 内部管理
          });
        },
        log: (level, message, data) => {
          if (level === 'error') {
            console.error(`[KnowledgeWorkflow] ${message}`, data);
          } else if (level === 'warn') {
            console.warn(`[KnowledgeWorkflow] ${message}`, data);
          } else {
            console.log(`[KnowledgeWorkflow] ${message}`, data);
          }
        },
      };

      // info 设置超时
      const timeoutPromise = new Promise<WorkflowJobResult>((_, reject) => {
        setTimeout(() => reject(new Error(`Job timed out after ${handler.timeoutMs}ms`)), handler.timeoutMs);
      });

      result = await Promise.race([
        handler.execute(job, context),
        timeoutPromise,
      ]);
    } catch (error) {
      result = {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }

    // info 处理结果
    if (result.status === 'completed') {
      job.status = 'completed';
      job.progress = 100;
      this.emit({ type: 'job:completed', jobId: job.id, jobType: job.type, baseId: job.baseId, itemId: job.itemId });
    } else if (result.status === 'cancelled') {
      job.status = 'cancelled';
      this.emit({ type: 'job:cancelled', jobId: job.id, jobType: job.type, baseId: job.baseId, itemId: job.itemId });
    } else {
      // info 重试逻辑
      if (job.retryCount < job.maxRetries) {
        job.retryCount++;
        job.status = 'pending';
        job.error = result.error;
        const delay = handler.retryBaseDelayMs * Math.pow(2, job.retryCount - 1);
        setTimeout(() => {
          this.pendingJobs.push({ job, enqueueTime: Date.now() });
          this.processQueue();
        }, delay);
      } else {
        job.status = 'failed';
        job.error = result.error;
        this.emit({
          type: 'job:failed', jobId: job.id, jobType: job.type,
          baseId: job.baseId, itemId: job.itemId, error: result.error,
        });
      }
    }

    job.updatedAt = Date.now();
    this.activeJobs.delete(job.id);

    // info 继续处理队列
    this.processQueue();
  }

  // info 取消作业
  cancel(jobId: string): boolean {
    const job = this.jobs.get(jobId);
    if (!job || job.status === 'completed' || job.status === 'cancelled') return false;
    job.status = 'cancelled';
    job.updatedAt = Date.now();
    this.emit({ type: 'job:cancelled', jobId: job.id, jobType: job.type, baseId: job.baseId, itemId: job.itemId });
    return true;
  }

  // info 获取作业状态
  getJob(jobId: string): WorkflowJob | undefined {
    return this.jobs.get(jobId);
  }

  // info 获取所有作业
  getAllJobs(): WorkflowJob[] {
    return [...this.jobs.values()];
  }

  // info 获取活跃作业数
  get activeJobCount(): number {
    return this.activeJobs.size;
  }

  // info 获取待处理作业数
  get pendingJobCount(): number {
    return this.pendingJobs.length;
  }

  // info 销毁工作流服务
  destroy(): void {
    this.lockManager.destroy();
    this.handlers.clear();
    this.jobs.clear();
    this.activeJobs.clear();
    this.pendingJobs.length = 0;
    this.listeners.clear();
  }
}