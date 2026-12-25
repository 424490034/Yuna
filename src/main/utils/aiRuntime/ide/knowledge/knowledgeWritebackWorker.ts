/**
 * knowledgeWritebackWorker — 回写任务后台 worker（认领、执行、失败退避重试）
 */
import { KnowledgeWritebackJobStore } from '../../../nodeServer/store/ai/knowledgeWritebackJobStore';
import type { AIKnowledgeWritebackJob } from '../../../nodeServer/types/ai/knowledgeType';
import { emitKnowledgeWritebackEvent } from './knowledgeWritebackEvents';
import { executeWritebackJob } from './knowledgeWritebackRunner';
import { computeNextRetryDelayMs } from './knowledgeWritebackSummaryCore';
import { WRITEBACK_LEASE_MS } from './knowledgeWritebackPolicyCore';

// info 单次调度最多处理任务数
const WORKER_BATCH_LIMIT = 8;
// info 错误文本截断上限（避免超长/敏感内容落库）
const JOB_ERROR_MAX_CHARS = 1000;

// info worker 进程内状态
let workerTimer: ReturnType<typeof setTimeout> | null = null;
let workerProcessing = false;
let workerInitialized = false;

/**
 * 调度后台 worker 在指定延迟后处理任务（已有定时器时合并）
 * @param delayMs 延迟毫秒
 */
export function scheduleKnowledgeWritebackWorker(delayMs = 0): void {
  if (workerTimer) {
    return;
  }
  workerTimer = setTimeout(() => {
    workerTimer = null;
    void processDueWritebackJobs();
  }, Math.max(0, delayMs));
  // info 不阻止主进程退出
  workerTimer.unref?.();
}

/**
 * 启动时恢复未完成任务的一次延迟调度（幂等）
 */
export function initKnowledgeWritebackWorker(): void {
  if (workerInitialized) {
    return;
  }
  workerInitialized = true;
  scheduleKnowledgeWritebackWorker(1500);
}

/**
 * 停止 worker 定时器并重置运行态（仅测试用）
 */
export function stopKnowledgeWritebackWorkerForTest(): void {
  if (workerTimer) {
    clearTimeout(workerTimer);
    workerTimer = null;
  }
  workerInitialized = false;
  workerProcessing = false;
}

// info 截断错误文本
function normalizeJobError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.slice(0, JOB_ERROR_MAX_CHARS);
}

// info 任务失败处理：按预算安排重试或标记失败
async function handleJobFailure(job: AIKnowledgeWritebackJob, error: unknown): Promise<void> {
  const message = normalizeJobError(error);
  const delay = computeNextRetryDelayMs(job.attempts);
  if (delay === null) {
    await KnowledgeWritebackJobStore.updateWritebackJob(job.id, {
      status: 'failed',
      lastError: message,
      leaseUntil: 0,
    });
  } else {
    await KnowledgeWritebackJobStore.updateWritebackJob(job.id, {
      status: 'queued',
      nextRetryAt: Date.now() + delay,
      leaseUntil: 0,
      lastError: message,
    });
    scheduleKnowledgeWritebackWorker(delay);
  }
  emitKnowledgeWritebackEvent({
    threadId: job.threadId,
    assistantMessageId: job.assistantMessageId,
    jobId: job.id,
    kind: 'job',
  });
}

/**
 * 处理到期回写任务（单飞；空队列或异常安全返回）
 */
export async function processDueWritebackJobs(): Promise<void> {
  if (workerProcessing) {
    return;
  }
  workerProcessing = true;
  try {
    // info 单次调度最多认领 WORKER_BATCH_LIMIT 个到期任务
    let processed = 0;
    while (processed < WORKER_BATCH_LIMIT) {
      const open = await KnowledgeWritebackJobStore.listOpenWritebackJobs(100);
      const now = Date.now();
      const due = open
        .filter(
          (job) =>
            (job.status === 'queued' && job.nextRetryAt <= now) ||
            (job.status === 'running' && job.leaseUntil <= now),
        )
        .sort((left, right) => left.createdAt - right.createdAt)[0];
      if (!due) {
        break;
      }
      processed += 1;
      // info 条件认领，防止重复执行
      const claimed = await KnowledgeWritebackJobStore.claimWritebackJob(
        due.id,
        now,
        WRITEBACK_LEASE_MS,
      );
      if (!claimed) {
        continue;
      }
      const attempts = due.attempts + 1;
      await KnowledgeWritebackJobStore.updateWritebackJob(due.id, { attempts, nextRetryAt: 0 });
      const claimedJob: AIKnowledgeWritebackJob = { ...due, attempts, status: 'running' };
      try {
        await executeWritebackJob(claimedJob);
      } catch (error) {
        await handleJobFailure(claimedJob, error);
      }
    }
    // info 本轮达批量上限时继续调度下一轮
    if (processed >= WORKER_BATCH_LIMIT) {
      scheduleKnowledgeWritebackWorker(0);
    }
  } catch {
    // info 调度循环异常不阻塞主进程；由下一次入队/重试触发
  } finally {
    workerProcessing = false;
  }
}
