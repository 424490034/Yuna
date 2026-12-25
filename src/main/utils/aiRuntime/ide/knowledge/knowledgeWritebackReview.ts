/**
 * knowledgeWritebackReview — 待审核回写候选的通过/编辑后通过/拒绝
 *
 * 人工审核通过视作明确授权：应用前重新读取目标当前状态与锚点；
 * 冲突/锚点失效/非 note 目标不覆盖，保留 pending 并记录 reviewNote。
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { KnowledgeWritebackCandidateStore } from '../../../nodeServer/store/ai/knowledgeWritebackCandidateStore';
import type {
  AIKnowledgeItem,
  AIKnowledgeWritebackCandidate,
} from '../../../nodeServer/types/ai/knowledgeType';
import {
  createWritebackNoteItem,
  inspectWritebackTarget,
  type WritebackApplyCandidate,
  type WritebackApplyResult,
} from './knowledgeWritebackApply';
import { updateWritebackNoteItem } from './knowledgeWritebackApplyUpdate';
import { emitKnowledgeWritebackEvent } from './knowledgeWritebackEvents';
import {
  validateExtractionCandidate,
  type NormalizedExtractionCandidate,
} from './knowledgeWritebackValidateCore';

// info 审核入参
export interface ReviewWritebackCandidateInput {
  /** 候选 ID */
  id: string;
  /** 审核结论 */
  decision: 'approve' | 'reject';
  /** 审核时编辑的字段（仅 approve 使用） */
  edited?: { title?: string; markdown?: string; oldText?: string | null };
}

// info 记录审核失败说明并抛出错误（候选保持 pending）
async function failReview(
  row: AIKnowledgeWritebackCandidate,
  message: string,
): Promise<never> {
  await KnowledgeWritebackCandidateStore.updateWritebackCandidate(row.id, {
    reviewNote: message,
  });
  emitKnowledgeWritebackEvent({
    threadId: row.sourceThreadId,
    assistantMessageId: row.sourceAssistantMessageId,
    jobId: row.jobId,
    kind: 'candidate',
  });
  throw new Error(message);
}

// info 合并审核编辑字段后的候选
function mergeEditedFields(
  row: AIKnowledgeWritebackCandidate,
  edited: ReviewWritebackCandidateInput['edited'],
): { title: string | null; markdown: string; oldText: string | null } {
  const title = edited?.title !== undefined ? edited.title.trim() : row.title;
  const markdown = edited?.markdown !== undefined ? edited.markdown.trim() : row.markdown;
  let oldText = row.oldText;
  if (edited?.oldText !== undefined) {
    oldText = edited.oldText === null ? null : edited.oldText;
  }
  return { title, markdown, oldText };
}

// info 校验审核后的候选字段
function validateReviewedCandidate(
  row: AIKnowledgeWritebackCandidate,
  merged: { title: string | null; markdown: string; oldText: string | null },
): { ok: true; candidate: NormalizedExtractionCandidate } | { ok: false; reason: string } {
  const raw = {
    baseId: row.baseId,
    action: row.action,
    targetItemId: row.targetItemId ?? undefined,
    title: merged.title ?? undefined,
    markdown: merged.markdown,
    oldText: merged.oldText ?? undefined,
    reason: row.reason || '人工审核通过的知识沉淀',
    confidence: Number.isFinite(row.confidence) ? row.confidence : 0.5,
  };
  return validateExtractionCandidate(raw, [{ baseId: row.baseId }]);
}

/**
 * 审核一个待处理的回写候选
 * @param input 候选 ID、结论与可选编辑内容
 * @returns 审核后的候选行
 * @throws 参数/状态非法或应用失败时抛出中文错误
 */
export async function reviewWritebackCandidate(
  input: ReviewWritebackCandidateInput,
): Promise<AIKnowledgeWritebackCandidate> {
  const id = (input.id ?? '').trim();
  if (!id) {
    throw new Error('候选 ID 不能为空');
  }
  if (input.decision !== 'approve' && input.decision !== 'reject') {
    throw new Error('审核结论必须为 approve 或 reject');
  }
  const row = await KnowledgeWritebackCandidateStore.getWritebackCandidate(id);
  if (!row) {
    throw new Error(`回写候选不存在: ${id}`);
  }
  if (row.status !== 'pending') {
    throw new Error('候选已处理，不能重复审核');
  }
  const now = +new Date();
  // info 拒绝：仅更新状态并通知 UI
  if (input.decision === 'reject') {
    await KnowledgeWritebackCandidateStore.updateWritebackCandidate(row.id, {
      status: 'rejected',
      reviewedAt: now,
    });
    emitKnowledgeWritebackEvent({
      threadId: row.sourceThreadId,
      assistantMessageId: row.sourceAssistantMessageId,
      jobId: row.jobId,
      kind: 'candidate',
    });
    return { ...row, status: 'rejected', reviewedAt: now };
  }
  // info 通过：合并编辑内容并校验字段
  const merged = mergeEditedFields(row, input.edited);
  const validated = validateReviewedCandidate(row, merged);
  if (!validated.ok) {
    return await failReview(row, validated.reason);
  }
  const candidate = validated.candidate;
  const base = await AIKnowledgeStore.getKnowledgeDetail(candidate.baseId);
  if (!base) {
    return await failReview(row, '目标知识库不存在或已删除');
  }
  const context = {
    threadId: row.sourceThreadId,
    assistantMessageId: row.sourceAssistantMessageId,
    jobId: row.jobId,
    dedupeKey: row.dedupeKey,
  };
  let applyResult: WritebackApplyResult;
  if (candidate.action === 'create') {
    applyResult = await createWritebackNoteItem({
      baseId: candidate.baseId,
      title: candidate.title ?? '知识沉淀',
      markdown: candidate.markdown,
      context,
    });
  } else {
    // info 更新/冲突动作需读取目标知识项（审核通过允许按当前版本应用）
    const item: AIKnowledgeItem | undefined = candidate.targetItemId
      ? await AIKnowledgeStore.getItemById(candidate.targetItemId)
      : undefined;
    if (!item || item.baseId !== candidate.baseId) {
      return await failReview(row, '目标知识项不存在或不属于该知识库');
    }
    if (candidate.action === 'conflict') {
      // info 冲突候选：目标为可写 note 项则按追加应用，否则不允许自动改写
      const inspection = await inspectWritebackTarget(base, item);
      if (!inspection.isNote) {
        return await failReview(row, '目标知识项不是 AI 沉淀的 note 知识项，不能自动改写');
      }
      if (inspection.content === null) {
        return await failReview(row, '目标知识项正文不可读取，请先检查知识库文件');
      }
      const appendCandidate: WritebackApplyCandidate = {
        ...candidate,
        action: 'append',
        oldText: null,
        baseVersion: null,
        baseHash: null,
      };
      applyResult = await updateWritebackNoteItem({
        candidate: appendCandidate,
        base,
        item,
        context,
      });
    } else {
      const updateCandidate: WritebackApplyCandidate = {
        ...candidate,
        baseVersion: null,
        baseHash: null,
      };
      applyResult = await updateWritebackNoteItem({
        candidate: updateCandidate,
        base,
        item,
        context,
      });
    }
  }
  // info 应用结果处理
  if (!applyResult.ok) {
    const message = applyResult.conflict
      ? applyResult.reason
      : `应用失败: ${applyResult.error}`;
    return await failReview(row, message);
  }
  await KnowledgeWritebackCandidateStore.updateWritebackCandidate(row.id, {
    status: 'approved',
    appliedItemId: applyResult.appliedItemId || null,
    reviewedAt: now,
    reviewNote: '',
    title: merged.title,
    markdown: merged.markdown,
    oldText: merged.oldText,
  });
  emitKnowledgeWritebackEvent({
    threadId: row.sourceThreadId,
    assistantMessageId: row.sourceAssistantMessageId,
    jobId: row.jobId,
    kind: 'candidate',
  });
  return {
    ...row,
    status: 'approved',
    appliedItemId: applyResult.appliedItemId || null,
    reviewedAt: now,
    reviewNote: '',
    title: merged.title,
    markdown: merged.markdown,
    oldText: merged.oldText,
  };
}
