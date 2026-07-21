import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../../ai/tools/repository/EmbeddingService';
import { KnowledgeLockManager } from '../../KnowledgeLockManager';

// info 搜索结果项类型
interface KbSearchResultItem {
  title: string;
  content: string;
  score: number;
  source: string;
}

// info 搜索成功输出类型
interface KbSearchSuccessOutput {
  results: KbSearchResultItem[];
}

// info 搜索错误输出类型
interface KbSearchErrorOutput {
  error: string;
}

// info 创建 kb__search 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
export function createKbSearchToolEntry(): ToolEntry {
  // info 定义搜索参数 schema
  const searchSchema = z.object({
    knowledgeBaseId: z.number().int().describe('知识库ID'),
    query: z.string().min(2).max(500).describe('搜索查询语句，自然语言描述'),
    mode: z.enum(['hybrid', 'vector', 'keyword']).default('hybrid').describe('搜索模式：混合/向量/关键词'),
    documentCount: z.number().int().min(1).max(50).default(5).describe('返回结果数，默认5'),
  });

  return {
    name: 'kb__search',
    namespace: 'kb',
    description: '语义搜索知识库内容，支持混合/向量/关键词三种模式',
    defer: 'auto',
    applies: (scope) => scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: '语义搜索知识库内容，支持混合/向量/关键词三种模式',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: searchSchema as any,
      execute: async (input: {
        knowledgeBaseId: number;
        query: string;
        mode: 'hybrid' | 'vector' | 'keyword';
        documentCount: number;
      }): Promise<string> => {
        try {
          const { knowledgeBaseId, query, documentCount } = input;

          // info 在 per-base 锁保护下执行搜索，同一知识库的搜索请求串行执行
          return await KnowledgeLockManager.getInstance().runExclusive(
            knowledgeBaseId,
            async () => {
              // info 获取知识库详情
              const base = await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
              if (!base) {
                return JSON.stringify({ error: `未找到ID为 ${knowledgeBaseId} 的知识库` });
              }

              // info 生成查询向量（向量/混合模式需要）
              let queryVector: number[] | undefined;
              const supportsVector = base.searchMode === 'hybrid' || base.searchMode === 'vector';

              if (supportsVector && base.embeddingModelId) {
                queryVector = (await EmbeddingService.generateEmbedding(
                  base.embeddingModelId,
                  query,
                )) ?? undefined;
              }

              // info 调用搜索服务
              const searchResults = await KnowledgeSearchService.search({
                query,
                knowledgeBaseId,
                queryVector,
                topK: documentCount,
              });

              // info 转换为输出格式
              const results: KbSearchResultItem[] = searchResults.map((r) => ({
                title: r.itemName,
                content: r.content,
                score: r.score,
                source: r.itemPath,
              }));

              aiLogger.info(
                `[kb__search] 搜索成功: kbId=${knowledgeBaseId}, query="${query}", results=${results.length}`,
              );

              const output: KbSearchSuccessOutput = { results };
              return JSON.stringify(output);
            },
          );
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          aiLogger.error(`[kb__search] 搜索失败: ${errorMsg}`);

          const output: KbSearchErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}
