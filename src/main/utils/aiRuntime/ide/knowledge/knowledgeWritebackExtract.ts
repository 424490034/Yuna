/**
 * knowledgeWritebackExtract — 回写提取的模型分组调用与原始候选校验
 *
 * 输入可写挂载库与任务快照：收集相关已有片段 → 按回写模型路由分组 →
 * 独立调用提取模型 → 严格解析 JSON → 字段/敏感/范围校验 → 返回原始候选。
 */
import { KnowledgeSearchService } from '../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../ai/tools/repository/EmbeddingService';
import type {
  AIKnowledgeModel,
  AIKnowledgeWritebackJob,
} from '../../../nodeServer/types/ai/knowledgeType';
import { callWritebackExtractionModel } from './knowledgeWritebackModel';
import {
  buildExtractionSystemPrompt,
  buildExtractionUserPrompt,
  parseExtractionOutput,
  type ExtractionBaseContext,
  type ExtractionRelatedSnippet,
} from './knowledgeWritebackPromptCore';
import {
  validateExtractionCandidate,
  type NormalizedExtractionCandidate,
} from './knowledgeWritebackValidateCore';
import {
  resolveExtractionRoute,
  type ExtractionRoute,
} from './knowledgeWritebackPolicyCore';
import type { KnowledgeWritebackSettings } from './knowledgeSettingsReader';

// info 可写挂载库（含知识库详情与合并后的回写要求）
export interface WritableBaseInternal extends ExtractionBaseContext {
  /** 知识库详情（含模型专用配置等） */
  base: AIKnowledgeModel;
}

// info 带路由分组的已校验原始候选
export interface ExtractedCandidate {
  /** 校验归一后的候选 */
  candidate: NormalizedExtractionCandidate;
  /** 所属回写模型路由键 */
  routeKey: string;
}

// info 提取调用汇总
export interface ExtractionCallSummary {
  /** 通过校验的原始候选 */
  candidates: ExtractedCandidate[];
  /** 被丢弃项及原因 */
  skipped: Array<{ baseId: number | null; reason: string }>;
  /** 敏感内容拒绝数量 */
  rejectedSensitive: number;
}

// info 模型调用函数类型（测试可注入）
export type ExtractionModelCaller = (input: {
  route: ExtractionRoute;
  threadId?: string;
  system: string;
  prompt: string;
}) => Promise<string>;

// info 路由分组键
function makeRouteKey(route: ExtractionRoute): string {
  return `${route.provider}\u0000${route.modelId}`;
}

// info 为单个库收集相关已有文档片段（失败返回空）
async function collectBaseRelatedSnippets(
  base: WritableBaseInternal,
  query: string,
): Promise<ExtractionRelatedSnippet[]> {
  try {
    // info 向量模式按需生成查询向量；生成失败则回退关键词
    let queryVector: number[] | undefined;
    const supportsVector = base.base.searchMode === 'hybrid' || base.base.searchMode === 'vector';
    if (supportsVector && base.base.embeddingModelId) {
      try {
        queryVector =
          (await EmbeddingService.generateEmbedding(base.base.embeddingModelId, query)) ?? undefined;
      } catch {
        queryVector = undefined;
      }
    }
    const results = await KnowledgeSearchService.search({
      query,
      knowledgeBaseId: base.baseId,
      queryVector,
      topK: 3,
    });
    return results
      .filter((item) => item.itemId)
      .map((item) => ({
        baseId: base.baseId,
        itemId: item.itemId,
        itemName: item.itemName,
        snippet: item.content,
      }));
  } catch {
    // info 关联片段只是辅助信息，失败不影响提取调用
    return [];
  }
}

/**
 * 按回写模型路由分组调用提取模型并校验原始候选
 * @param params 任务、可写库、回写设置与可选模型调用函数
 * @returns 原始候选与丢弃统计
 */
export async function extractCandidatesForJob(params: {
  job: AIKnowledgeWritebackJob;
  bases: readonly WritableBaseInternal[];
  settings: KnowledgeWritebackSettings;
  callModel?: ExtractionModelCaller;
}): Promise<ExtractionCallSummary> {
  const callModel = params.callModel ?? callWritebackExtractionModel;
  const summary: ExtractionCallSummary = { candidates: [], skipped: [], rejectedSensitive: 0 };
  if (params.bases.length === 0) {
    return summary;
  }
  // info 关联片段：按库收集一次（跨路由组共享），受 prompt 构建器预算约束
  const relatedSnippets: ExtractionRelatedSnippet[] = [];
  const relatedQuery = params.job.userText.trim().slice(0, 2000);
  if (relatedQuery) {
    for (const base of params.bases) {
      const snippets = await collectBaseRelatedSnippets(base, relatedQuery);
      relatedSnippets.push(...snippets);
    }
  }
  // info 按提取路由分组（同组一次模型调用）
  const groups = new Map<string, { route: ExtractionRoute; bases: WritableBaseInternal[] }>();
  for (const base of params.bases) {
    const route = resolveExtractionRoute({
      mode: params.settings.writebackModelMode,
      sessionRoute: { provider: params.job.provider, modelId: params.job.modelId },
      baseWritebackProvider: base.base.writebackProvider,
      baseWritebackModel: base.base.writebackModel,
    });
    const routeKey = makeRouteKey(route);
    const group = groups.get(routeKey);
    if (group) {
      group.bases.push(base);
    } else {
      groups.set(routeKey, { route, bases: [base] });
    }
  }
  // info 逐路由组独立调用模型（不使用主对话上下文与缓存）
  for (const [routeKey, group] of groups) {
    const raw = await callModel({
      route: group.route,
      threadId: params.job.threadId,
      system: buildExtractionSystemPrompt(),
      prompt: buildExtractionUserPrompt({
        userText: params.job.userText,
        assistantText: params.job.assistantText,
        bases: group.bases,
        relatedSnippets,
      }),
    });
    const parsed = parseExtractionOutput(raw);
    if (!parsed.ok) {
      throw new Error(`回写提取输出解析失败: ${parsed.error}`);
    }
    // info 逐条校验候选
    for (const rawCandidate of parsed.candidates) {
      const validated = validateExtractionCandidate(rawCandidate, group.bases);
      if (!validated.ok) {
        const baseId =
          typeof rawCandidate === 'object' && rawCandidate !== null && !Array.isArray(rawCandidate)
            ? typeof (rawCandidate as { baseId?: unknown }).baseId === 'number'
              ? ((rawCandidate as { baseId: number }).baseId)
              : null
            : null;
        if (validated.reason.includes('敏感内容')) {
          summary.rejectedSensitive += 1;
        }
        summary.skipped.push({ baseId, reason: validated.reason });
        continue;
      }
      summary.candidates.push({ candidate: validated.candidate, routeKey });
    }
  }
  return summary;
}
