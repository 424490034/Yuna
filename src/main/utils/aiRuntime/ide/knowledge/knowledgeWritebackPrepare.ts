/**
 * knowledgeWritebackPrepare — 回写候选落地前检查（同标题冲突/非 note 目标/锚点/重复）
 *
 * 将模型提取的原始候选结合知识库现状归一为可持久化候选：
 * 记录提案依据的版本/哈希、冲突原因；重复追加等无操作直接跳过。
 */
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AIKnowledgeItem } from '../../../nodeServer/types/ai/knowledgeType';
import {
  inspectWritebackTarget,
  type WritebackTargetInspection,
} from './knowledgeWritebackApply';
import {
  isMarkdownAlreadyPresent,
  isUniqueAnchor,
} from './knowledgeWritebackPolicyCore';
import type { ExtractedCandidate, WritableBaseInternal } from './knowledgeWritebackExtract';
import {
  makeCandidateDedupeKey,
  type NormalizedExtractionCandidate,
} from './knowledgeWritebackValidateCore';

// info 准备阶段归一后的候选
export interface PreparedWritebackCandidate {
  /** 归一后的候选 */
  candidate: NormalizedExtractionCandidate;
  /** 目标可写库 */
  base: WritableBaseInternal;
  /** 提案依据版本（更新类） */
  baseVersion: number | null;
  /** 提案依据内容哈希 */
  baseHash: string | null;
  /** 冲突/转审核原因（空串表示无冲突） */
  conflictReason: string;
}

// info 准备汇总
export interface PrepareWritebackResult {
  /** 去重后的可持久化候选 */
  prepared: PreparedWritebackCandidate[];
  /** 被跳过的候选及原因 */
  skipped: Array<{ baseId: number | null; reason: string }>;
}

// info 判断知识项是否为 note 知识项
function isNoteItem(item: AIKnowledgeItem): boolean {
  return item.type === 'note' && item.source === 'note';
}

/**
 * 结合知识库现状检查并归一候选
 * @param params 已校验原始候选与可写库列表
 * @returns 准备结果
 */
export async function prepareWritebackCandidates(params: {
  extracted: readonly ExtractedCandidate[];
  bases: readonly WritableBaseInternal[];
}): Promise<PrepareWritebackResult> {
  const result: PrepareWritebackResult = { prepared: [], skipped: [] };
  // info 按知识库缓存知识项列表，避免逐个候选重复查询
  const itemsByBase = new Map<number, AIKnowledgeItem[]>();
  const loadItems = async (baseId: number): Promise<AIKnowledgeItem[]> => {
    const cached = itemsByBase.get(baseId);
    if (cached) {
      return cached;
    }
    try {
      const items = await AIKnowledgeStore.getItemsByBaseId(baseId);
      itemsByBase.set(baseId, items);
      return items;
    } catch {
      itemsByBase.set(baseId, []);
      return [];
    }
  };
  // info 同任务内按归一后去重键去重
  const seen = new Map<string, PreparedWritebackCandidate>();
  for (const item of params.extracted) {
    const base = params.bases.find((candidateBase) => candidateBase.baseId === item.candidate.baseId);
    if (!base) {
      result.skipped.push({ baseId: item.candidate.baseId, reason: '目标知识库不在可写挂载范围' });
      continue;
    }
    const candidate: NormalizedExtractionCandidate = { ...item.candidate };
    let conflictReason = '';
    let baseVersion: number | null = null;
    let baseHash: string | null = null;
    const items = await loadItems(base.baseId);
    if (candidate.action === 'create') {
      // info 同标题 note 项已存在：不静默新建/覆盖，转人工审核的 conflict 候选
      const title = (candidate.title ?? '').trim();
      const existing = items.find((row) => isNoteItem(row) && row.name.trim() === title);
      if (existing) {
        candidate.action = 'conflict';
        candidate.targetItemId = existing.id;
        conflictReason = '已存在同标题的 note 知识项，需人工确认合并或新建';
        const inspection = await inspectWritebackTarget(base.base, existing);
        baseVersion = inspection.version;
        baseHash = inspection.hash;
      }
    } else {
      // info 更新/冲突动作必须指向本库存在的知识项
      const targetId = candidate.targetItemId ?? '';
      const target = items.find((row) => row.id === targetId && row.baseId === base.baseId);
      if (!target) {
        result.skipped.push({ baseId: base.baseId, reason: '目标知识项不存在或不属于该知识库' });
        continue;
      }
      const inspection: WritebackTargetInspection = await inspectWritebackTarget(base.base, target);
      if (!inspection.isNote) {
        candidate.action = 'conflict';
        conflictReason = '目标知识项不是 AI 沉淀的 note 知识项，不能自动改写';
      } else if (inspection.content === null) {
        candidate.action = 'conflict';
        conflictReason = '目标知识项正文不可读取，需人工审核';
      } else if (candidate.action === 'append') {
        if (isMarkdownAlreadyPresent(inspection.content, candidate.markdown)) {
          result.skipped.push({ baseId: base.baseId, reason: '追加内容已存在（重复）' });
          continue;
        }
      } else if (candidate.action === 'revise') {
        if (!isUniqueAnchor(inspection.content, candidate.oldText ?? '')) {
          candidate.action = 'conflict';
          conflictReason = '修订锚点失效（在目标正文中未找到或非唯一匹配）';
        }
      } else if (candidate.action === 'conflict') {
        conflictReason = conflictReason || '模型标记为冲突，需人工审核';
      }
      baseVersion = inspection.version;
      baseHash = inspection.hash;
    }
    const dedupeKey = makeCandidateDedupeKey(candidate);
    const prepared: PreparedWritebackCandidate = {
      candidate,
      base,
      baseVersion,
      baseHash,
      conflictReason,
    };
    const existingPrepared = seen.get(dedupeKey);
    if (!existingPrepared || candidate.confidence > existingPrepared.candidate.confidence) {
      seen.set(dedupeKey, prepared);
    }
  }
  result.prepared = [...seen.values()];
  return result;
}
