// info 异步任务队列管理器
// info 管理知识库索引任务的入队、调度、执行、重试和恢复
// info 支持按知识库公平调度、心跳存活判定、取消传播与有界裁剪
import { jobStore } from './JobStore';
import type {
  Job,
  JobLane,
  JobMaintenanceOptions,
  JobMaintenanceResult,
  JobQueueStats,
  JobType,
} from './JobTypes';
import {
  JOB_HEARTBEAT_INTERVAL_MS,
  JOB_HEARTBEAT_TIMEOUT_MS,
  JOB_MAINTENANCE_INTERVAL_MS,
  JOB_MAX_TERMINAL_ROWS,
  JOB_RETENTION_MS,
  JobCancelledError,
} from './JobTypes';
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
  // info 按知识库统计运行中任务数，用于公平调度配额
  private runningBaseCounts = new Map<number, number>();
  // info 已请求取消的任务 id，供处理器在阶段边界主动中止
  private cancelledJobIds = new Set<string>();
  private readonly maxConcurrent = 3;
  private pollTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private maintenanceTimer: NodeJS.Timeout | null = null;
  private pumpScheduled = false;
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

    // info 立即触发任务检查（事件驱动核心），同一轮内的多次入队合并为一次泵送
    this.schedulePump();

    return job;
  }

  // info 启动任务处理循环
  startProcessing(): void {
    if (this.processing) return;
    this.processing = true;
    aiLogger.info('[JobManager] 启动任务处理循环');

    this.pollTimer = setInterval(() => this.processLoop(), this.pollInterval);
    this.unrefTimer(this.pollTimer);

    // info 运行中任务定时刷新心跳，避免长任务因无进度回调被误判失活
    this.heartbeatTimer = setInterval(
      () => this.heartbeatRunningJobs(),
      JOB_HEARTBEAT_INTERVAL_MS,
    );
    this.unrefTimer(this.heartbeatTimer);

    // info 定时执行失活判定与有界裁剪，防止 knowledge_jobs 无界增长
    this.maintenanceTimer = setInterval(
      () => this.runMaintenance(),
      JOB_MAINTENANCE_INTERVAL_MS,
    );
    this.unrefTimer(this.maintenanceTimer);

    // info 启动即执行一次维护，清理上次运行遗留的失活与超期记录
    this.runMaintenance();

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
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.maintenanceTimer) {
      clearInterval(this.maintenanceTimer);
      this.maintenanceTimer = null;
    }
    this.pumpScheduled = false;
    aiLogger.info('[JobManager] 停止任务处理循环');
  }

  // info 获取任务状态
  getJobStatus(jobId: string): Job | undefined {
    return jobStore.getJobById(jobId);
  }

  // info 获取队列深度统计
  getQueueStats(): JobQueueStats {
    return jobStore.getQueueStats();
  }

  // info 判断任务是否已被取消（内存取消集合或数据库终态）
  isJobCancelled(jobId: string): boolean {
    if (this.cancelledJobIds.has(jobId)) return true;
    return jobStore.getJobById(jobId)?.status === 'cancelled';
  }

  // info 处理器在阶段边界调用：任务已取消时抛出取消错误，中断后续耗时步骤
  throwIfCancelled(jobId: string): void {
    if (this.isJobCancelled(jobId)) {
      throw new JobCancelledError(jobId);
    }
  }

  // info 取消任务：待处理立即取消，运行中标记取消并传播到处理器阶段边界
  cancelJob(jobId: string): boolean {
    const job = jobStore.getJobById(jobId);
    if (!job) return false;
    if (
      job.status === 'completed' ||
      job.status === 'failed' ||
      job.status === 'cancelled'
    ) {
      return false;
    }

    this.cancelledJobIds.add(jobId);
    jobStore.updateJobStatus(jobId, 'cancelled', {
      error: '用户取消',
      completedAt: Date.now(),
    });
    if (job.status === 'running') {
      this.updateJobProgress(jobId, job.progress, '任务已取消');
    }
    // info 取消待处理任务可能让出候选位，补一次泵送避免空转等待轮询
    this.schedulePump();
    aiLogger.info(`[JobManager] 取消任务: ${jobId}`);
    return true;
  }

  // info 启动恢复：按心跳阈值复活未超时任务，超时任务判定失活，避免误复活
  async recoverJobs(): Promise<void> {
    aiLogger.info('[JobManager] 开始恢复中断任务');

    const now = Date.now();
    const runningJobs = jobStore.getRunningJobs();
    let revived = 0;
    let failed = 0;

    for (const job of runningJobs) {
      // info 本进程仍在执行的任务不做恢复处理，避免重复执行
      if (this.runningJobIds.has(job.id)) continue;

      const lastBeat = job.updatedAt ?? job.startedAt ?? job.createdAt;
      const silenceMs = now - lastBeat;

      if (silenceMs <= JOB_HEARTBEAT_TIMEOUT_MS) {
        // info 心跳新鲜：复位为待处理，交由调度循环续跑
        jobStore.reviveJob(job.id, now);
        revived++;
        aiLogger.info(
          `[JobManager] 复活任务: id=${job.id}, type=${job.type}, 静默=${silenceMs}ms`,
        );
        continue;
      }

      // info 心跳超时：判定失活，标记失败且不再复活
      jobStore.updateJobStatus(job.id, 'failed', {
        error: `任务心跳超时（静默 ${silenceMs}ms），放弃复活`,
        completedAt: now,
      });
      failed++;
      aiLogger.warn(
        `[JobManager] 放弃复活: id=${job.id}, type=${job.type}, 静默=${silenceMs}ms`,
      );
    }

    aiLogger.info(
      `[JobManager] 恢复完成: 复活 ${revived} 个，失活 ${failed} 个`,
    );
  }

  // info 刷新运行中任务心跳（供定时器与测试直接调用）
  heartbeatRunningJobs(now: number = Date.now()): number {
    const ids = Array.from(this.runningJobIds);
    return jobStore.touchHeartbeats(ids, now);
  }

  // info 队列维护：失活运行任务判定、滞留待处理取消、终态有界裁剪
  runMaintenance(options?: JobMaintenanceOptions): JobMaintenanceResult {
    const now = options?.now ?? Date.now();
    const retentionMs = options?.retentionMs ?? JOB_RETENTION_MS;
    const maxTerminalRows = options?.maxTerminalRows ?? JOB_MAX_TERMINAL_ROWS;
    const heartbeatTimeoutMs =
      options?.heartbeatTimeoutMs ?? JOB_HEARTBEAT_TIMEOUT_MS;

    // info 仅处理非本进程持有的运行中任务，避免误伤活跃执行
    let failedStaleRunning = 0;
    for (const job of jobStore.getRunningJobs()) {
      if (this.runningJobIds.has(job.id)) continue;
      const lastBeat = job.updatedAt ?? job.startedAt ?? job.createdAt;
      if (now - lastBeat > heartbeatTimeoutMs) {
        jobStore.updateJobStatus(job.id, 'failed', {
          error: `任务心跳超时（静默 ${now - lastBeat}ms），判定失活`,
          completedAt: now,
        });
        failedStaleRunning++;
      }
    }

    // info 滞留待处理任务按保留期取消，防止历史僵尸任务无限占用队列
    const cancelledStalePending = jobStore.cancelStalePendingJobs(
      now - retentionMs,
      now,
      '任务滞留超时，已自动取消',
    );

    // info 终态任务按保留期与保留上限裁剪
    const trimmed = jobStore.trimTerminalJobs({
      now,
      retentionMs,
      maxTerminalRows,
    });

    const stats = jobStore.getQueueStats();
    aiLogger.info(
      `[JobManager] 队列维护: pending=${stats.pending}, running=${stats.running}, completed=${stats.completed}, failed=${stats.failed}, cancelled=${stats.cancelled}, 失活=${failedStaleRunning}, 过期取消=${cancelledStalePending}, 超期删除=${trimmed.deletedByAge}, 超限删除=${trimmed.deletedByLimit}`,
    );

    return {
      failedStaleRunning,
      cancelledStalePending,
      deletedByAge: trimmed.deletedByAge,
      deletedByLimit: trimmed.deletedByLimit,
    };
  }

  // info 合并调度：同一轮内多次触发只安排一次泵送
  private schedulePump(): void {
    if (this.pumpScheduled) return;
    this.pumpScheduled = true;
    setImmediate(() => {
      this.pumpScheduled = false;
      this.processLoop();
    });
  }

  // info 处理轮询：按知识库通道公平选取待处理任务并执行
  private processLoop(): void {
    if (!this.processing) return;

    const availableSlots = this.maxConcurrent - this.runningJobIds.size;
    if (availableSlots <= 0) return;

    // info 通道数量与每通道候选数均有上限，避免深队列下查询放大
    const maxLanes = Math.max(1, this.maxConcurrent * 4);
    const perLaneLimit = availableSlots + this.maxConcurrent;
    const lanes = jobStore.getPendingJobsByLane({ perLaneLimit, maxLanes });
    if (lanes.length === 0) return;

    const selected = this.selectFairJobs(lanes, availableSlots);
    for (const job of selected) {
      this.executeJob(job);
    }
  }

  // info 公平选取：按通道轮转填充槽位，单通道不超过均分配额，防止队头阻塞
  private selectFairJobs(lanes: JobLane[], availableSlots: number): Job[] {
    const laneCount = Math.max(1, lanes.length);
    const perLaneCap = Math.max(
      1,
      Math.ceil(this.maxConcurrent / laneCount),
    );
    const selected: Job[] = [];
    const selectedIds = new Set<string>();
    const selectedByBase = new Map<number, number>();
    let progressed = true;

    while (selected.length < availableSlots && progressed) {
      progressed = false;
      for (const lane of lanes) {
        if (selected.length >= availableSlots) break;

        const running = this.runningBaseCounts.get(lane.baseId) ?? 0;
        const picked = selectedByBase.get(lane.baseId) ?? 0;
        if (running + picked >= perLaneCap) continue;

        const next = lane.jobs.find(
          (job) =>
            !this.runningJobIds.has(job.id) && !selectedIds.has(job.id),
        );
        if (!next) continue;

        selected.push(next);
        selectedIds.add(next.id);
        selectedByBase.set(lane.baseId, picked + 1);
        progressed = true;
      }
    }

    return selected;
  }

  // info 执行单个任务
  private executeJob(job: Job): void {
    this.runningJobIds.add(job.id);
    this.runningBaseCounts.set(
      job.baseId,
      (this.runningBaseCounts.get(job.baseId) ?? 0) + 1,
    );

    // info 更新状态为运行中，同时写入启动时间（首次心跳基准）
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
        const remaining = (this.runningBaseCounts.get(job.baseId) ?? 1) - 1;
        if (remaining <= 0) {
          this.runningBaseCounts.delete(job.baseId);
        } else {
          this.runningBaseCounts.set(job.baseId, remaining);
        }
        this.cancelledJobIds.delete(job.id);
        // info 任务结束即补位泵送，避免等待下一轮轮询造成吞吐空窗
        this.schedulePump();
      });
  }

  // info 带重试的任务执行（指数退避，取消不重试）
  private async runJobWithRetry(job: Job): Promise<void> {
    let retries = 0;

    // info 报告任务开始
    this.updateJobProgress(job.id, 0, '任务开始');

    // info 重试上限兜底：maxRetries 异常缺失时回退默认值，避免调度循环静默跳过任务
    const maxRetries = job.maxRetries ?? 3;

    while (retries <= maxRetries) {
      if (this.isJobCancelled(job.id)) {
        this.finishCancelled(job, '任务在执行前被取消');
        return;
      }

      try {
        await this.dispatchJob(job);

        // info 取消传播：处理器返回后再确认一次，已取消不落为完成
        if (this.isJobCancelled(job.id)) {
          this.finishCancelled(job, '任务在完成前被取消');
          return;
        }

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
        // info 取消错误或标记取消：直接收尾，不做重试
        if (err instanceof JobCancelledError || this.isJobCancelled(job.id)) {
          const reason = err instanceof Error ? err.message : '任务已取消';
          this.finishCancelled(job, reason);
          return;
        }

        retries++;
        const errMsg = err instanceof Error ? err.message : String(err);
        aiLogger.error(
          `[JobManager] 任务失败: id=${job.id}, type=${job.type}, retry=${retries}/${maxRetries}, error=${errMsg}`,
        );

        if (retries > maxRetries) {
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
          `重试第 ${retries}/${maxRetries} 次`,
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

  // info 取消收尾：写入取消终态，不覆盖进度信息
  private finishCancelled(job: Job, reason: string): void {
    jobStore.updateJobStatus(job.id, 'cancelled', {
      error: reason,
      completedAt: Date.now(),
    });
    // info 取当前进度快照（可能已推进），保留取消时的实际进度
    const current = jobStore.getJobById(job.id);
    this.updateJobProgress(job.id, current?.progress ?? job.progress, '任务已取消');
    aiLogger.info(
      `[JobManager] 任务已取消: id=${job.id}, type=${job.type}, reason=${reason}`,
    );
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

  // info 定时器解除引用：锁存在时不让维护定时器阻止进程退出
  private unrefTimer(timer: NodeJS.Timeout): void {
    (timer as { unref?: () => void }).unref?.();
  }
}

// info 全局单例
export const jobManager = new JobManager();
