/**
 * knowledgeWritebackApply — 回写落地：创建 AI note 知识项与目标检查
 *
 * 仅允许创建新的 note 知识项，或修改 AI 生成的 note 知识项快照文件；
 * 版本/哈希/oldText 锚点校验失败返回冲突结果，绝不覆盖非 note 来源知识项。
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import { KnowledgeItemVersionStore } from '../../../nodeServer/store/ai/knowledgeItemVersionStore';
import { knowledgeWorkflowService } from '../../../ai/tools/repository/KnowledgeWorkflowService';
import type {
  AIKnowledgeItem,
  AIKnowledgeModel,
} from '../../../nodeServer/types/ai/knowledgeType';
import { computeContentHash } from './knowledgeWritebackPolicyCore';
import {
  isNoteItem,
  readNoteSnapshot,
  recordItemVersion,
  type WritebackApplyContext,
  type WritebackApplyResult,
} from './knowledgeWritebackApplyCore';

export type {
  WritebackApplyCandidate,
  WritebackApplyContext,
  WritebackApplyResult,
  WritebackApplySuccess,
} from './knowledgeWritebackApplyCore';

// info 目标知识项检查结果（提取阶段判定冲突用）
export interface WritebackTargetInspection {
  /** 是否 AI note 知识项 */
  isNote: boolean;
  /** 当前版本（非 note 为 null） */
  version: number | null;
  /** 当前正文哈希（不可读为 null） */
  hash: string | null;
  /** 当前正文（不可读为 null） */
  content: string | null;
}

/**
 * 创建新的 AI note 知识项（幂等：先查幂等键，命中则尝试按标题找回既有项）
 * @param params 目标库、标题、正文与落地上下文
 * @returns 落地结果
 */
export async function createWritebackNoteItem(params: {
  baseId: number;
  title: string;
  markdown: string;
  context: WritebackApplyContext;
}): Promise<WritebackApplyResult> {
  const idempotencyKey = `kbwb:${params.context.jobId}:${params.context.dedupeKey}`;
  try {
    // info 幂等兜底：之前已成功创建则不再重复创建
    const alreadyProcessed = await AIKnowledgeStore.checkIdempotency(idempotencyKey);
    if (alreadyProcessed) {
      const items = await AIKnowledgeStore.getItemsByBaseId(params.baseId);
      const existing = items
        .filter((item) => isNoteItem(item) && item.name === params.title)
        .sort((left, right) => right.createdAt - left.createdAt)[0];
      if (existing) {
        return { ok: true, appliedItemId: existing.id, version: 1, skipped: true };
      }
      return { ok: true, appliedItemId: '', version: 1, skipped: true };
    }
    // info 复用既有 note 知识项创建与入队链路
    const created = await knowledgeWorkflowService.addItems({
      baseId: params.baseId,
      source: 'note',
      name: params.title,
      noteContent: params.markdown,
      idempotencyKey,
    });
    if (!created.success) {
      return { ok: false, conflict: false, error: created.error ?? '创建知识项失败' };
    }
    const data = (created.data ?? {}) as { itemId?: string };
    const itemId = data.itemId ?? '';
    const versionRow = await KnowledgeItemVersionStore.getLatestItemVersion(itemId);
    // info addItems 已完成索引入队并保存幂等键；补记 version=1 快照供后续修订校验
    if (itemId && !versionRow) {
      await recordItemVersion({
        baseId: params.baseId,
        itemId,
        version: 1,
        content: params.markdown,
        hash: computeContentHash(params.markdown),
        changeKind: 'create',
        context: params.context,
      });
    }
    return { ok: true, appliedItemId: itemId, version: 1 };
  } catch (error) {
    return { ok: false, conflict: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * 检查目标知识项是否可回写及其当前内容/版本/哈希
 * @param base 目标知识库
 * @param item 目标知识项
 * @returns 检查结果（读取失败不抛出）
 */
export async function inspectWritebackTarget(
  base: AIKnowledgeModel,
  item: AIKnowledgeItem,
): Promise<WritebackTargetInspection> {
  if (!isNoteItem(item)) {
    return { isNote: false, version: null, hash: null, content: null };
  }
  try {
    const snapshot = await readNoteSnapshot(base, item);
    return {
      isNote: true,
      version: snapshot.version,
      hash: snapshot.hash,
      content: snapshot.content,
    };
  } catch {
    // info 读取失败按不可用处理，由调用方转人工审核
    const latest = await KnowledgeItemVersionStore.getLatestItemVersion(item.id).catch(() => undefined);
    return { isNote: true, version: latest?.version ?? 1, hash: null, content: null };
  }
}
