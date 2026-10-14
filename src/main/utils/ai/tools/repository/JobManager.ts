// info 异步任务队列管理器
// info 管理知识库索引任务的入队、调度、执行、重试和恢复
// info 支持最大并发数控制、指数退避重试、启动恢复
import { jobStore } from './JobStore';
import type { Job, JobType } from './JobTypes';
import {
  handleReindexJob,
  handleReindexItemJob,
  handleDeleteItemJob,
  handleAddItemJob,
  handleScanJob,
} from './JobHandlers';
import { aiLogger } from '../../../logger';

// info 任务进度数据结构
export interface JobProgress {
  jobId: string;
  type: string;
  baseId: number;
  itemId?: string;
  status: string;
  progress: number; // 0-100
  message?: string;
  updatedAt: number;
}

class JobManager {
  private processing = false;
  private runningJobIds = new Set<string>();
  private readonly maxConcurrent = 3;
  private pollTimer: NodeJS.Timeout | null = null;
  private readonly pollInterval = 5000; // 5 秒轮询间隔（作为事件驱动的后备）

  // info 进度追踪
  private progressMap = new Map<string, JobProgress>();
  private progressListeners = new Set<(progress: JobProgress) => void>();

  // info 更新任务进度
  updateJobProgress(jobId: string, progress: number, message?: string): void {
    const job = jobStore.getJobById(jobId);
    if (!job) return;

    const progressData: JobProgress = {
      jobId,
      type: job.type,
      baseId: job.baseId,
      itemId: job.itemId,
      status: job.status,
      progress,
      message,
      updatedAt: Date.now(),
    };

    this.progressMap.set(jobId, progressData);

    // info 通知监听器
    for (const listener of this.progressListeners) {
      listener(progressData);
    }
  }

  // info 获取所有活跃任务的进度
  getActiveProgress(): JobProgress[] {
    const active: JobProgress[] = [];
    for (const jobId of this.runningJobIds) {
      const progress = this.progressMap.get(jobId);
      if (progress) active.push(progress);
    }
    return active;
  }

  // info 订阅进度更新
  onProgress(callback: (progress: JobProgress) => void): () => void {
    this.progressListeners.add(callback);
    return () => this.progressListeners.delete(callback);
  }

  // info 获取指定知识库的任务进度
  getBaseProgress(baseId: number): JobProgress[] {
    const result: JobProgress[] = [];
    for (const progress of this.progressMap.values()) {
      if (progress.baseId === baseId) result.push(progress);
    }
    return result;
  }

  // info 入队新任务
  async enqueueJob(
    type: JobType,
    baseId: number,
    itemId?: string,
    idempotencyKey?: string,
  ): Promise<Job> {
    const job = jobStore.createJob(type, baseId, itemId, undefined, idempotencyKey);

    aiLogger.info(
      `[JobManager] 入队任务: id=${job.id}, type=${type}, baseId=${baseId}${
        itemId ? `, itemId=${itemId}` : ''
      }${idempotencyKey ? `, idempotencyKey=${idempotencyKey}` : ''}`,
    );

    // info 立即触发任务检查（事件驱动核心）
    setImmediate(() => this.processLoop());

    return job;
  }

  // info 启动任务处理循环
  startProcessing(): void {
    if (this.processing) return;
    this.processing = true;
    aiLogger.info('[JobManager] 启动任务处理循环');
    this.pollTimer = setInterval(() => this.processLoop(), this.pollInterval);
    // info 立即执行第一轮检查
    this.processLoop();
  }

  // info 停止任务处理循环
  stopProcessing(): void {
    this.processing = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    aiLogger.info('[JobManager] 停止任务处理循环');
  }

  // info 获取任务状态
  getJobStatus(jobId: string): Job | undefined {
    return jobStore.getJobById(jobId);
  }

  // info 取消任务（仅待处理任务可取消）
  cancelJob(jobId: string): boolean {
    const job = jobStore.getJobById(jobId);
    if (!job) return false;
    if (job.status !== 'pending') return false;

    jobStore.updateJobStatus(jobId, 'cancelled');
    aiLogger.info(`[JobManager] 取消任务: ${jobId}`);
    return true;
  }

  // info 启动恢复：标记运行中任务为失败，待处理任务保留
  async recoverJobs(): Promise<void> {
    aiLogger.info('[JobManager] 开始恢复中断任务');

    // info 标记运行中任务为失败
    const runningJobs = jobStore.getRunningJobs();
    for (const job of runningJobs) {
      aiLogger.warn(
        `[JobManager] 恢复中断任务: id=${job.id}, type=${job.type}, baseId=${job.baseId}`,
      );
      jobStore.updateJobStatus(job.id, 'failed', {
        error: '应用关闭导致任务中断',
        completedAt: Date.now(),
      });
    }

    aiLogger.info(
      `[JobManager] 恢复完成: ${runningJobs.length} 个运行中任务已标记为失败`,
    );
  }

  // info 处理轮询：检查可用槽位，取出待处理任务执行
  private processLoop(): void {
    if (!this.processing) return;

    // info 计算可用槽位
    const availableSlots =
      this.maxConcurrent - this.runningJobIds.size;
    if (availableSlots <= 0) return;

    // info 取出待处理任务
    const pendingJobs = jobStore.getPendingJobs(availableSlots);
    if (pendingJobs.length === 0) return;

    for (const job of pendingJobs) {
      // info 双重检查：防止已在 runningJobIds 中
      if (this.runningJobIds.has(job.id)) continue;
      this.executeJob(job);
    }
  }

  // info 执行单个任务
  private executeJob(job: Job): void {
    this.runningJobIds.add(job.id);

    // info 更新状态为运行中
    jobStore.updateJobStatus(job.id, 'running', {
      startedAt: Date.now(),
    });

    // info 异步执行，不阻塞轮询
    this.runJobWithRetry(job)
      .catch((err) => {
        aiLogger.error(
          `[JobManager] 任务执行异常: id=${job.id}, error=${String(err)}`,
        );
      })
      .finally(() => {
        this.runningJobIds.delete(job.id);
      });
  }

  // info 带重试的任务执行（指数退避）
  private async runJobWithRetry(job: Job): Promise<void> {
    let retries = 0;

    // info 报告任务开始
    this.updateJobProgress(job.id, 0, '任务开始');

    // info 重试上限兜底：maxRetries 异常缺失时回退默认值，避免调度循环静默跳过任务
    const maxRetries = job.maxRetries ?? 3;

    while (retries <= maxRetries) {
      try {
        await this.dispatchJob(job);

        // info 执行成功
        jobStore.updateJobStatus(job.id, 'completed', {
          progress: 100,
          completedAt: Date.now(),
        });
        this.updateJobProgress(job.id, 100, '任务完成');
        aiLogger.info(
          `[JobManager] 任务完成: id=${job.id}, type=${job.type}, baseId=${job.baseId}`,
        );
        return;
      } catch (err: unknown) {
        retries++;
        const errMsg = err instanceof Error ? err.message : String(err);
        aiLogger.error(
          `[JobManager] 任务失败: id=${job.id}, type=${job.type}, retry=${retries}/${job.maxRetries}, error=${errMsg}`,
        );

        if (retries > job.maxRetries) {
          // info 超过最大重试次数
          jobStore.updateJobStatus(job.id, 'failed', {
            error: errMsg,
            retryCount: retries,
            completedAt: Date.now(),
          });
          this.updateJobProgress(job.id, 0, `任务失败: ${errMsg}`);
          aiLogger.error(
            `[JobManager] 任务已达最大重试次数: id=${job.id}, type=${job.type}`,
          );
          return;
        }

        // info 更新重试信息
        jobStore.updateJobStatus(job.id, 'running', {
          error: errMsg,
          retryCount: retries,
        });
        this.updateJobProgress(
          job.id,
          0,
          `重试第 ${retries}/${job.maxRetries} 次`,
        );

        // info 指数退避：2^retry * 1000ms（retry=1 时 2s，retry=2 时 4s，retry=3 时 8s）
        const delay = Math.pow(2, retries) * 1000;
        aiLogger.info(
          `[JobManager] 任务重试等待: id=${job.id}, delay=${delay}ms`,
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  // info 分发任务到对应处理器
  private async dispatchJob(job: Job): Promise<void> {
    switch (job.type) {
      case 'reindex':
        await handleReindexJob(job);
        break;
      case 'reindex-item':
        await handleReindexItemJob(job);
        break;
      case 'delete-item':
        await handleDeleteItemJob(job);
        break;
      case 'add-item':
        await handleAddItemJob(job);
        break;
      case 'scan':
        await handleScanJob(job);
        break;
      default:
        throw new Error(`未知任务类型: ${job.type}`);
    }
  }
}

// info 全局单例
export const jobManager = new JobManager();