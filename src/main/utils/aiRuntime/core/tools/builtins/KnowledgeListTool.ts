import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import type {
  AIKnowledgeModel,
  AIKnowledgeItem,
} from '../../../../nodeServer/types/ai/knowledgeType';

// info 创建 kb__list 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
export function createKbListToolEntry(): ToolEntry {
  const kbListSchema = z.object({
    repositoryId: z.string().optional().describe('知识库ID，不提供则返回所有知识库列表'),
  });

  return {
    name: 'kb__list',
    namespace: 'kb',
    description: '获取知识库列表或特定知识库的目录索引',
    defer: 'auto',
    applies: (scope) => scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: '获取知识库列表或特定知识库的目录索引',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: kbListSchema as any,
      execute: async (input: { repositoryId?: string }) => {
        try {
          const { repositoryId } = input;

          if (repositoryId) {
            // info 获取指定知识库的详情及其文件列表
            const id = Number(repositoryId);
            if (isNaN(id)) {
              return JSON.stringify({ error: `无效的知识库ID: ${repositoryId}` });
            }

            const base = await AIKnowledgeStore.getKnowledgeDetail(id);
            if (!base) {
              return JSON.stringify({ error: `未找到ID为 ${repositoryId} 的知识库` });
            }

            const items = await AIKnowledgeStore.getItemsByBaseId(id);
            return JSON.stringify({
              knowledgeBase: {
                id: base.id,
                name: base.name,
                description: base.description,
                status: base.status,
                documentCount: base.documentCount,
              },
              items: items.map((item: AIKnowledgeItem) => ({
                id: item.id,
                name: item.name,
                path: item.path,
                status: item.status,
                chunkCount: item.chunkCount,
              })),
            });
          }

          // info 返回所有知识库列表
          const { list } = await AIKnowledgeStore.getKnowledgeList(1, 1000);
          aiLogger.info('[kb__list] 查询成功: 返回所有知识库列表');

          return JSON.stringify({
            knowledgeBases: list.map((base: AIKnowledgeModel) => ({
              id: base.id,
              name: base.name,
              description: base.description,
              status: base.status,
              documentCount: base.documentCount,
            })),
          });
        } catch (error) {
          aiLogger.error(`[kb__list] 查询失败: error=${String(error)}`);
          return JSON.stringify({ error: String(error) });
        }
      },
    }),
  };
}
