/**
 * knowledgeWritebackRunnerHelpers — 回写任务执行辅助（候选行/直接应用/可写库/任务收尾）
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { KnowledgeWritebackJobStore } from '../../../nodeServer/store/ai/knowledgeWritebackJobStore';
import { KnowledgeWritebackCandidateStore } from '../../../nodeServer/store/ai/knowledgeWritebackCandidateStore';
import type {
  AIKnowledgeWritebackCandidate,
  AIKnowledgeWritebackJob,
} from '../../../nodeServer/types/ai/knowledgeType';
import type { EffectiveKnowledgeMount } from './knowledgeMountCore';
import type { WritableBaseInternal } from './knowledgeWritebackExtract';
import type { PreparedWritebackCandidate } from './knowledgeWritebackPrepare';
import {
  createWritebackNoteItem,
  type WritebackApplyResult,
} from './knowledgeWritebackApply';
import { updateWritebackNoteItem } from './knowledgeWritebackApplyUpdate';
import { emitKnowledgeWritebackEvent } from './knowledgeWritebackEvents';
import { resolveEffectiveWritebackPolicy } from './knowledgeWritebackPolicyCore';
import type { KnowledgeWritebackSettings } from './knowledgeSettingsReader';

/**
 * 构造候选持久化行（初始 pending，带提案依据的版本/哈希）
 * @param job 所属任务
 * @param prepared 准备后的候选
 * @param dedupeKey 去重键
 * @param reviewNote 冲突/转审核说明
 * @returns 候选行
 */
export function buildCandidateRow(
  job: AIKnowledgeWritebackJob,
  prepared: PreparedWritebackCandidate,
  dedupeKey: string,
  reviewNote: string,
): AIKnowledgeWritebackCandidate {
  const now = +new Date();
  return {
    id: KnowledgeWritebackCandidateStore.getId(),
    jobId: job.id,
    baseId: prepared.candidate.baseId,
    targetItemId: prepared.candidate.targetItemId,
    action: prepared.candidate.action,
    title: prepared.candidate.title,
    markdown: prepared.candidate.markdown,
    oldText: prepared.candidate.oldText,
    reason: prepared.candidate.reason,
    confidence: prepared.candidate.confidence,
    status: 'pending',
    reviewNote,
    baseVersion: prepared.baseVersion,
    baseHash: prepared.baseHash,
    sourceThreadId: job.threadId,
    sourceAssistantMessageId: job.assistantMessageId,
    appliedItemId: null,
    dedupeKey,
    createdAt: now,
    reviewedAt: 0,
  };
}

/**
 * 应用单个已准备候选（直接写入路径）
 * @param job 所属任务
 * @param prepared 候选与目标库
 * @param row 候选持久化行（版本/去重键依据）
 * @returns 落地结果
 */
export async function applyPreparedCandidate(
  job: AIKnowledgeWritebackJob,
  prepared: PreparedWritebackCandidate,
  row: AIKnowledgeWritebackCandidate,
): Promise<WritebackApplyResult> {
  const candidate = prepared.candidate;
  const context = {
    threadId: job.threadId,
    assistantMessageId: job.assistantMessageId,
    jobId: job.id,
    dedupeKey: row.dedupeKey,
  };
  if (candidate.action === 'create') {
    return await createWritebackNoteItem({
      baseId: candidate.baseId,
      title: candidate.title ?? '知识沉淀',
      markdown: candidate.markdown,
      context,
    });
  }
  // info 读取目标知识库与知识项（实时校验）
  const base = await AIKnowledgeStore.getKnowledgeDetail(candidate.baseId);
  if (!base) {
    return { ok: false, conflict: true, reason: '目标知识库不存在' };
  }
  const item = candidate.targetItemId
    ? await AIKnowledgeStore.getItemById(candidate.targetItemId)
    : undefined;
  if (!item || item.baseId !== candidate.baseId) {
    return { ok: false, conflict: true, reason: '目标知识项不存在或不属于该知识库' };
  }
  return await updateWritebackNoteItem({
    candidate: { ...candidate, baseVersion: row.baseVersion, baseHash: row.baseHash },
    base,
    item,
    context,
  });
}

/**
 * 解析可写挂载对应的知识库详情（合并库级/挂载级回写要求）
 * @param mounts 有效挂载（调用方已筛可写）
 * @param settings 全局回写设置
 * @returns 可写库上下文
 */
export async function resolveWritableBases(
  mounts: readonly EffectiveKnowledgeMount[],
  settings: KnowledgeWritebackSettings,
): Promise<WritableBaseInternal[]> {
  const bases: WritableBaseInternal[] = [];
  for (const mount of mounts) {
    const base = await AIKnowledgeStore.getKnowledgeDetail(mount.knowledgeBaseId);
    if (!base) {
      continue;
    }
    const extractionInstructions = [
      base.extractionInstructions?.trim() ?? '',
      mount.extractionInstructions.trim(),
    ]
      .filter(Boolean)
      .join('\n');
    bases.push({
      baseId: base.id,
      name: base.name,
      description: base.description ?? '',
      extractionInstructions,
      writeMode: mount.writeMode,
      writebackPolicy: resolveEffectiveWritebackPolicy(base.writebackPolicy, settings.writebackPolicy),
      base,
    });
  }
  return bases;
}

/**
 * 更新任务终态并推送状态事件
 * @param job 任务
 * @param status 终态
 * @param resultJson 结果摘要 JSON
 */
export async function finishWritebackJob(
  job: AIKnowledgeWritebackJob,
  status: AIKnowledgeWritebackJob['status'],
  resultJson: string,
): Promise<void> {
  await KnowledgeWritebackJobStore.updateWritebackJob(job.id, {
    status,
    resultJson,
    lastError: '',
    leaseUntil: 0,
  });
  emitKnowledgeWritebackEvent({
    threadId: job.threadId,
    assistantMessageId: job.assistantMessageId,
    jobId: job.id,
    kind: 'job',
  });
}
