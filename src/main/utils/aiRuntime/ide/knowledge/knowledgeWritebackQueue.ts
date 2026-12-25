/**
 * knowledgeWritebackQueue — 回写任务入队与手动重试入口
 */
import { KnowledgeWritebackJobStore } from '../../../nodeServer/store/ai/knowledgeWritebackJobStore';
import type { AIKnowledgeWritebackJob } from '../../../nodeServer/types/ai/knowledgeType';
import { resolveEffectiveMounts } from './knowledgeMountService';
import { selectWritableMounts } from './knowledgeMountCore';
import { emitKnowledgeWritebackEvent } from './knowledgeWritebackEvents';
import { scheduleKnowledgeWritebackWorker } from './knowledgeWritebackWorker';
import { WRITEBACK_MAX_ATTEMPTS } from './knowledgeWritebackSummaryCore';

export {
  initKnowledgeWritebackWorker,
  processDueWritebackJobs,
  scheduleKnowledgeWritebackWorker,
  stopKnowledgeWritebackWorkerForTest,
} from './knowledgeWritebackWorker';

// info 任务快照文本上限
const JOB_USER_TEXT_MAX_CHARS = 200000;
const JOB_ASSISTANT_TEXT_MAX_CHARS = 200000;

// info 入队输入
export interface EnqueueTurnWritebackInput {
  /** 会话线程 ID */
  threadId: string;
  /** 工作区根路径（项目挂载解析用） */
  workspaceRoot?: string;
  /** 触发助手消息 ID */
  assistantMessageId: string;
  /** 触发用户消息 ID */
  userMessageId: string;
  /** 用户直接输入快照 */
  userText: string;
  /** 最终助手回答快照 */
  assistantText: string;
  /** 完成回答的会话 provider */
  provider: string;
  /** 完成回答的会话模型 ID */
  modelId: string;
}

// info 入队结果
export interface EnqueueTurnWritebackResult {
  /** 是否成功新建任务 */
  enqueued: boolean;
  /** 任务 ID（已存在时返回既有 ID） */
  jobId?: string;
  /** 未入队原因 */
  reason?: string;
}

/**
 * 回答完整结束后入队回写提取任务（幂等：同线程+助手消息仅一条）
 * @param input 任务快照
 * @returns 入队结果
 */
export async function enqueueTurnWriteback(
  input: EnqueueTurnWritebackInput,
): Promise<EnqueueTurnWritebackResult> {
  const threadId = (input.threadId ?? '').trim();
  const assistantMessageId = (input.assistantMessageId ?? '').trim();
  if (!threadId || !assistantMessageId) {
    return { enqueued: false, reason: 'missing-id' };
  }
  const assistantText = (input.assistantText ?? '').trim();
  if (!assistantText) {
    return { enqueued: false, reason: 'empty-answer' };
  }
  // info 仅存在可写挂载时才创建任务
  try {
    const mounts = await resolveEffectiveMounts({
      threadId,
      workspaceRoot: input.workspaceRoot,
    });
    if (selectWritableMounts(mounts).length === 0) {
      return { enqueued: false, reason: 'no-writable-mount' };
    }
  } catch {
    return { enqueued: false, reason: 'mount-resolve-failed' };
  }
  // info 幂等检查：已有任务直接返回
  const existing = await KnowledgeWritebackJobStore.getWritebackJobByTurn(
    threadId,
    assistantMessageId,
  );
  if (existing) {
    return { enqueued: false, jobId: existing.id, reason: 'already-enqueued' };
  }
  const now = +new Date();
  const job: AIKnowledgeWritebackJob = {
    id: KnowledgeWritebackJobStore.getId(),
    threadId,
    assistantMessageId,
    userMessageId: (input.userMessageId ?? '').trim(),
    userText: (input.userText ?? '').slice(0, JOB_USER_TEXT_MAX_CHARS),
    assistantText: assistantText.slice(0, JOB_ASSISTANT_TEXT_MAX_CHARS),
    provider: (input.provider ?? '').trim(),
    modelId: (input.modelId ?? '').trim(),
    workspaceRoot: (input.workspaceRoot ?? '').trim(),
    status: 'queued',
    attempts: 0,
    maxAttempts: WRITEBACK_MAX_ATTEMPTS,
    nextRetryAt: 0,
    leaseUntil: 0,
    lastError: '',
    resultJson: '',
    createdAt: now,
    updatedAt: now,
  };
  try {
    await KnowledgeWritebackJobStore.createWritebackJob(job);
  } catch (error) {
    // info 唯一键冲突（并发入队）按幂等返回既有任务
    const raced = await KnowledgeWritebackJobStore.getWritebackJobByTurn(
      threadId,
      assistantMessageId,
    );
    if (raced) {
      return { enqueued: false, jobId: raced.id, reason: 'already-enqueued' };
    }
    throw error;
  }
  emitKnowledgeWritebackEvent({
    threadId,
    assistantMessageId,
    jobId: job.id,
    kind: 'job',
  });
  scheduleKnowledgeWritebackWorker(0);
  return { enqueued: true, jobId: job.id };
}

/**
 * 手动重试失败的回写任务（重置尝试次数并重新排队）
 * @param id 任务 ID
 * @returns 更新后的任务
 */
export async function retryWritebackJob(id: string): Promise<AIKnowledgeWritebackJob> {
  const jobId = (id ?? '').trim();
  if (!jobId) {
    throw new Error('任务 ID 不能为空');
  }
  const job = await KnowledgeWritebackJobStore.getWritebackJob(jobId);
  if (!job) {
    throw new Error(`回写任务不存在: ${jobId}`);
  }
  if (job.status !== 'failed') {
    throw new Error('仅失败的回写任务可以重试');
  }
  await KnowledgeWritebackJobStore.updateWritebackJob(job.id, {
    status: 'queued',
    attempts: 0,
    nextRetryAt: 0,
    leaseUntil: 0,
    lastError: '',
  });
  emitKnowledgeWritebackEvent({
    threadId: job.threadId,
    assistantMessageId: job.assistantMessageId,
    jobId: job.id,
    kind: 'job',
  });
  scheduleKnowledgeWritebackWorker(0);
  return { ...job, status: 'queued', attempts: 0, nextRetryAt: 0, leaseUntil: 0, lastError: '' };
}
