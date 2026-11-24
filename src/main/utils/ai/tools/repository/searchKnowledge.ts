import * as z from 'zod';
// info 语义搜索知识库工具
import { KnowledgeSearchService } from './KnowledgeSearchService';
import type { KnowledgeSearchOutputItem } from './KnowledgeSearchService';
import { EmbeddingService } from './EmbeddingService';
import { knowledgeIndexStoreCache } from './KnowledgeIndexStoreCache';
import {
  knowledgeSearchQueryCache,
  makeKnowledgeQueryCacheKey,
} from './knowledgeQueryCache';
import type { AIKnowledgeModel } from '../../../nodeServer/types/ai/knowledgeType';
import type { AnyAgentTool, ToolModelOutput } from '../_shared/toolTypes';

// info 搜索知识库参数类型
type SearchKnowledgeParams = {
  query: string;
  knowledgeBaseName?: string;
  topK?: number;
};

// info 搜索知识库参数 Schema
const parameters = z.object({
  query: z
    .string()
    .describe('搜索查询，自然语言描述。可以是问题、关键词或短语。'),
  knowledgeBaseName: z
    .string()
    .describe('知识库名称（精确或模糊匹配）。为空则搜索全部已索引的知识库。')
    .optional(),
  topK: z.number().min(1).max(20).describe('返回结果数，默认 5。').optional(),
});

// info 知识库搜索结果项 Schema
const knowledgeSearchItemSchema = z.object({
  chunkId: z.string().describe('文档片段 ID'),
  content: z.string().describe('文档片段内容'),
  score: z.number().describe('相关性得分（越高越相关）'),
  rank: z.number().describe('排名'),
  itemName: z.string().describe('所属知识条目名称'),
  itemPath: z.string().describe('所属知识条目路径'),
  knowledgeBaseName: z.string().describe('所属知识库名称'),
  baseId: z.number().describe('知识库 ID'),
  itemId: z.string().describe('知识项 ID'),
});

// info D5: 知识库搜索成功输出 Schema — 结果数组（空数组表示成功但无匹配）
const knowledgeSearchSuccessSchema = z.object({
  query: z.string().describe('原始查询'),
  results: z
    .array(knowledgeSearchItemSchema)
    .describe('搜索结果列表（空数组表示无匹配）'),
});

// info D5: 知识库搜索错误输出 Schema — 基础设施失败
const knowledgeSearchErrorSchema = z.object({
  query: z.string().describe('原始查询'),
  error: z.string().describe('失败原因'),
});

// info D5: 知识库搜索输出 Schema — union 表达成功/失败二态
export const knowledgeSearchOutputSchema = z.union([
  knowledgeSearchSuccessSchema,
  knowledgeSearchErrorSchema,
]);

// info D5: 知识库搜索输出类型
export type KnowledgeSearchOutput = z.infer<typeof knowledgeSearchOutputSchema>;

// info D5: 类型守卫 — 判断输出是否为错误形态
function isKnowledgeSearchError(
  output: unknown,
): output is { query: string; error: string } {
  if (typeof output !== 'object' || output === null) return false;
  return (
    'error' in output &&
    typeof (output as { error: unknown }).error === 'string'
  );
}

// info D5: 把 execute 返回值转为模型可见内容
function knowledgeSearchModelOutput(output: unknown): ToolModelOutput {
  if (isKnowledgeSearchError(output)) {
    return { type: 'text', value: `知识库搜索失败: ${output.error}` };
  }
  // info 空结果引导文案 — 帮助模型理解无匹配而非失败，引导调整查询或换工具
  const result = output as { query: string; results: unknown[] };
  if (result.results.length === 0) {
    return {
      type: 'text',
      value: `知识库搜索完成但未找到相关内容。可尝试：1. 调整查询关键词；2. 使用 webSearch 搜索外部信息。`,
    };
  }
  return { type: 'json', value: result };
}

// info 读取知识库当前索引版本，失败时降级为 0 不阻断搜索
function resolveBaseIndexVersion(base: AIKnowledgeModel): number {
  try {
    return knowledgeIndexStoreCache.get(String(base.id)).getIndexVersion();
  } catch {
    return 0;
  }
}

// info 组合目标知识库的索引版本与配置签名，作为缓存失效依据
function makeBaseIndexSignature(base: AIKnowledgeModel): string {
  return [
    base.id,
    resolveBaseIndexVersion(base),
    base.updateTime ?? 0,
    base.searchMode ?? '',
    base.threshold ?? '',
    base.hybridAlpha ?? '',
    base.embeddingModelId ?? '',
    base.rerankModelId ?? '',
  ].join(':');
}

// info 复制搜索结果，避免调用方修改污染缓存
function cloneSearchResults(results: KnowledgeSearchOutputItem[]): KnowledgeSearchOutputItem[] {
  return results.map((result) => ({ ...result }));
}

// info 语义搜索知识库工具
export const searchKnowledge: AnyAgentTool<SearchKnowledgeParams> = {
  name: 'searchKnowledge',
  description:
    '在知识库中语义搜索相关文档片段。支持混合搜索（向量+关键词）。返回最相关的文档片段及其源文件路径。' +
    '当用户询问技术问题、项目文档或常规知识时，应优先使用此工具检索私人知识库。' +
    '如果未找到相关内容，再考虑使用 Web 搜索或其他方式。',
  parameters,
  // info D5: 输出 schema 约束 — 让 provider 做结构化输出
  outputSchema: knowledgeSearchOutputSchema,
  // info D5: 启用 provider 级 constrained decoding
  strict: true,
  // info D5: 模型可见内容转换 — 错误降级、空结果引导、成功透传
  toModelOutput: ({ output }) => knowledgeSearchModelOutput(output),
  execute: async (params: SearchKnowledgeParams) => {
    const { query, knowledgeBaseName, topK = 5 } = params;

    try {
      // info 确定目标知识库
      let bases = await KnowledgeSearchService.getIndexedKnowledgeBases();

      if (knowledgeBaseName) {
        const found =
          await KnowledgeSearchService.findKnowledgeBase(knowledgeBaseName);
        if (!found) {
          // info D5: 返回空结果对象（成功但无匹配），由 toModelOutput 引导
          return { query, results: [] };
        }
        bases = [found];
      }

      if (bases.length === 0) {
        // info D5: 返回空结果对象（成功但无匹配）
        return { query, results: [] };
      }

      // info 查询结果缓存键：query + 各目标库索引版本/配置，命中则跳过向量化与检索
      const indexSignature = bases.map((base) => makeBaseIndexSignature(base)).join('|');
      const cacheKey = makeKnowledgeQueryCacheKey({
        query,
        topK,
        knowledgeBaseName,
        indexSignature,
      });
      const cached = knowledgeSearchQueryCache.get(cacheKey);
      if (cached) {
        return {
          query: cached.query,
          results: cloneSearchResults(cached.results as KnowledgeSearchOutputItem[]),
        };
      }

      // info 跨知识库搜索
      const allResults: KnowledgeSearchOutputItem[] = [];

      for (const base of bases) {
        // info 如果知识库配置了向量搜索模式，尝试生成查询向量
        let queryVector: number[] | undefined;
        const supportsVector =
          base.searchMode === 'hybrid' || base.searchMode === 'vector';

        if (supportsVector && base.embeddingModelId) {
          queryVector =
            (await EmbeddingService.generateEmbedding(
              base.embeddingModelId,
              query,
              { indexVersion: resolveBaseIndexVersion(base) },
            )) ?? undefined;
        }

        const results = await KnowledgeSearchService.search({
          query,
          knowledgeBaseId: base.id,
          queryVector,
          topK: topK * 2, // info 多取一些用于跨库排序
        });
        allResults.push(...results);
      }

      // info 按 score 降序排列，同分按 chunkId 稳定，截断 topK
      const sorted = allResults
        .sort((a, b) => b.score - a.score || a.chunkId.localeCompare(b.chunkId))
        .slice(0, topK);

      // info 仅缓存成功结果；失败不写缓存，下次查询仍会重试
      knowledgeSearchQueryCache.set(cacheKey, {
        query,
        results: cloneSearchResults(sorted),
      });

      // info D5: 返回结构化对象（不再 JSON.stringify）
      return { query, results: sorted };
    } catch (error) {
      // info D5: 返回错误对象（原始 error，不含前缀），由 toModelOutput 统一加前缀避免双重前缀
      return {
        query,
        error: String(error),
      };
    }
  },
};
