import * as z from 'zod';
import { KnowledgeSearchService } from './KnowledgeSearchService';
import { AIKnowledgeStore } from '../../../nodeServer/store/ai/knowledge';
import type { AnyAgentTool } from '../_shared/toolTypes';

// info 知识库列表输出项类型
type KnowledgeListOutputItem = {
  id: number;
  name: string;
  status: string;
  itemCount: number;
  sampleSources: string[];
};

// info 知识库列表参数类型
type ListKnowledgeItemsParams = {
  query?: string;
};

// info 知识库列表参数 Schema
const parameters = z.object({
  query: z.string().describe('可选的过滤关键词，用于按名称或内容过滤知识库。不填则返回所有已完成的知识库。').optional(),
});

// info 样例来源数量限制
const SAMPLE_LIMIT = 8;

// info 浏览可用知识库，用于在搜索前发现知识库列表
// info 模型应先调用此工具了解有哪些知识库，再使用 searchKnowledge 搜索特定知识库
export const listKnowledgeItems: AnyAgentTool<ListKnowledgeItemsParams> = {
  name: 'listKnowledgeItems',
  description:
    '浏览用户可用的知识库列表，返回每个知识库的名称、状态、知识项数量和样例来源。' +
    '当用户询问"我的知识库"或需要了解有哪些知识库可用时，先调用此工具。' +
    '在调用 searchKnowledge 之前，用此工具确定目标知识库的 ID。',
  parameters,
  execute: async (params: ListKnowledgeItemsParams) => {
    const { query } = params;

    try {
      // info 获取所有已完成索引的知识库
      const bases = await KnowledgeSearchService.getIndexedKnowledgeBases();

      if (bases.length === 0) {
        return JSON.stringify({ items: [] });
      }

      // info 为每个知识库构建输出项
      const items: KnowledgeListOutputItem[] = await Promise.all(
        bases.map(async (base) => {
          const knowledgeItems =
            await AIKnowledgeStore.getItemsByBaseId(base.id);

          // info 获取前 SAMPLE_LIMIT 个已完成的知识项作为样例
          const completedItems = knowledgeItems.filter(
            (item) => item.status === 'completed',
          );
          const sampleSources = completedItems
            .slice(0, SAMPLE_LIMIT)
            .map((item) => item.name)
            .filter(Boolean);

          return {
            id: base.id,
            name: base.name,
            status: base.status,
            itemCount: knowledgeItems.length,
            sampleSources,
          };
        }),
      );

      // info 如果指定了过滤关键词，按名称过滤
      if (query) {
        const lowered = query.toLowerCase();
        const filtered = items.filter(
          (item) =>
            item.name.toLowerCase().includes(lowered) ||
            item.sampleSources.some((source) =>
              source.toLowerCase().includes(lowered),
            ),
        );
        return JSON.stringify({ items: filtered });
      }

      return JSON.stringify({ items });
    } catch (error) {
      return JSON.stringify({
        items: [],
        error: `获取知识库列表失败: ${String(error)}`,
      });
    }
  },
};
