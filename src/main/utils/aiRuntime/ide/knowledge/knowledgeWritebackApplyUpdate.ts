/**
 * knowledgeWritebackApplyUpdate — 对已有 AI note 知识项应用追加/修订
 *
 * 先校验目标为 note 项且版本/哈希/锚点与提案一致，再原子写入快照与版本记录，
 * 最后入队重索引；任何冲突都返回 conflict 结果交给人工审核。
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type {
  AIKnowledgeItem,
  AIKnowledgeModel,
} from '../../../nodeServer/types/ai/knowledgeType';
import {
  isNoteItem,
  readNoteSnapshot,
  recordItemVersion,
  writeFileAtomic,
  enqueueReindex,
  type NoteSnapshot,
  type WritebackApplyCandidate,
  type WritebackApplyContext,
  type WritebackApplyResult,
} from './knowledgeWritebackApplyCore';
import {
  applyAppendContent,
  applyReviseContent,
  computeContentHash,
  isMarkdownAlreadyPresent,
} from './knowledgeWritebackPolicyCore';

// info 校验目标项归属与版本/哈希
function verifyTargetSnapshot(
  item: AIKnowledgeItem,
  base: AIKnowledgeModel,
  candidate: WritebackApplyCandidate,
  snapshot: NoteSnapshot,
): { ok: true } | { ok: false; reason: string } {
  if (item.baseId !== candidate.baseId) {
    return { ok: false, reason: '目标知识项不属于该知识库' };
  }
  if (!isNoteItem(item)) {
    return { ok: false, reason: '目标知识项不是 AI 沉淀的 note 知识项，不能自动改写' };
  }
  if (item.baseId !== base.id) {
    return { ok: false, reason: '目标知识项不属于该知识库' };
  }
  // info 版本与哈希必须与提案时一致（防止并发覆盖）
  if (candidate.baseVersion !== null && candidate.baseVersion !== undefined) {
    if (snapshot.version !== candidate.baseVersion) {
      return { ok: false, reason: '目标知识项版本已变化（并发冲突）' };
    }
  }
  if (candidate.baseHash && snapshot.hash !== candidate.baseHash) {
    return { ok: false, reason: '目标知识项内容已变化（并发冲突）' };
  }
  return { ok: true };
}

/**
 * 对已有 AI note 知识项应用 append/revise 变更
 * @param params 候选（含目标 itemId）、目标库/项与落地上下文
 * @returns 落地结果
 */
export async function updateWritebackNoteItem(params: {
  candidate: WritebackApplyCandidate;
  base: AIKnowledgeModel;
  item: AIKnowledgeItem;
  context: WritebackApplyContext;
}): Promise<WritebackApplyResult> {
  const { candidate, base, item, context } = params;
  try {
    if (!isNoteItem(item)) {
      return { ok: false, conflict: true, reason: '目标知识项不是 AI 沉淀的 note 知识项，需人工审核' };
    }
    const snapshot = await readNoteSnapshot(base, item);
    const verified = verifyTargetSnapshot(item, base, candidate, snapshot);
    if (!verified.ok) {
      return { ok: false, conflict: true, reason: verified.reason };
    }
    // info 追加/修订正文纯变换；重复追加幂等跳过，锚点失配转冲突
    let nextContent: string;
    let changeKind: 'append' | 'revise';
    if (candidate.action === 'append') {
      if (isMarkdownAlreadyPresent(snapshot.content, candidate.markdown)) {
        return { ok: true, appliedItemId: item.id, version: snapshot.version, skipped: true };
      }
      nextContent = applyAppendContent(snapshot.content, candidate.markdown);
      changeKind = 'append';
    } else if (candidate.action === 'revise') {
      const revised = applyReviseContent(snapshot.content, candidate.oldText ?? '', candidate.markdown);
      if (!revised.ok) {
        return { ok: false, conflict: true, reason: revised.reason };
      }
      nextContent = revised.content;
      changeKind = 'revise';
    } else {
      return { ok: false, conflict: true, reason: '该候选动作不能直接改写知识项' };
    }
    // info 原子写快照文件并记录新版本
    writeFileAtomic(snapshot.filePath, nextContent);
    const nextVersion = snapshot.version + 1;
    await recordItemVersion({
      baseId: base.id,
      itemId: item.id,
      version: nextVersion,
      content: nextContent,
      hash: computeContentHash(nextContent),
      changeKind,
      context,
    });
    await AIKnowledgeStore.updateItem(item.id, { updatedAt: +new Date() });
    await enqueueReindex(base.id, item.id, nextVersion);
    return { ok: true, appliedItemId: item.id, version: nextVersion };
  } catch (error) {
    return { ok: false, conflict: false, error: error instanceof Error ? error.message : String(error) };
  }
}
