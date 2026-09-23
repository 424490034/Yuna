import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeLockManager } from '../../KnowledgeLockManager';
import type {
  AIKnowledgeModel,
  AIKnowledgeItem,
} from '../../../../nodeServer/types/ai/knowledgeType';
import { catalogToolDesc } from './catalogToolDesc';

/** kb__list 工具描述（目录覆盖优先） */
const KB_LIST_DESC = '获取知识库列表或特定知识库的目录索引';

// info 树节点类型
interface TreeNode {
  name: string;
  type: 'directory' | 'item';
  path?: string; // 完整路径（仅 item 类型）
  status?: string; // 处理状态（仅 item 类型）
  chunkCount?: number; // 分块数量（仅 item 类型）
  itemId?: string; // 知识项 ID（仅 item 类型）
  children?: TreeNode[]; // 子节点（仅 directory 类型）
}

// info 创建 kb__list 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
export function createKbListToolEntry(): ToolEntry {
  const kbListSchema = z.object({
    repositoryId: z.string().optional().describe('知识库ID，不提供则返回所有知识库列表'),
  });

  return {
    name: 'kb__list',
    namespace: 'kb',
    description: catalogToolDesc('tool.kbList', KB_LIST_DESC),
    defer: 'auto',
    applies: (scope) => scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: KB_LIST_DESC,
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

// info 创建 kb__tree 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
export function createKbTreeToolEntry(): ToolEntry {
  const kbTreeSchema = z.object({
    knowledgeBaseId: z.number().int().describe('知识库ID'),
  });

  return {
    name: 'kb__tree',
    namespace: 'kb',
    description: '获取知识库的目录组织结构树，AI 可根据树结构理解文档组织方式',
    defer: 'auto',
    applies: (scope) => scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: '获取知识库的目录组织结构树，AI 可根据树结构理解文档组织方式',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: kbTreeSchema as any,
      execute: async (input: { knowledgeBaseId: number }): Promise<string> => {
        const { knowledgeBaseId } = input;
        try {

          // info 使用知识库级锁，防止并发修改导致数据不一致
          return await KnowledgeLockManager.getInstance().runExclusive(knowledgeBaseId, async () => {
            // info 获取知识库详情
            const base = await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
            if (!base) {
              return JSON.stringify({ error: `未找到ID为 ${knowledgeBaseId} 的知识库` });
            }

            // info 获取知识库所有项
            const items = await AIKnowledgeStore.getItemsByBaseId(knowledgeBaseId);

            // info 构建目录树
            const tree = buildTreeFromItems(items);

            aiLogger.info(`[kb__tree] 知识库 ${base.name}（ID: ${knowledgeBaseId}）树构建成功: 共 ${items.length} 项`);

            return JSON.stringify({
              knowledgeBase: {
                id: base.id,
                name: base.name,
                description: base.description,
              },
              tree,
              totalItems: items.length,
            });
          });
        } catch (error) {
          aiLogger.error(`[kb__tree] 构建失败: knowledgeBaseId=${knowledgeBaseId}, error=${String(error)}`);
          return JSON.stringify({ error: String(error) });
        }
      },
    }),
  };
}

// info 从知识项列表构建目录树
// info 根据 items 的 path 字段按 "/" 分割，逐层插入目录结构
function buildTreeFromItems(items: AIKnowledgeItem[]): TreeNode[] {
  // info 虚拟根节点，简化递归构建
  const root: TreeNode = {
    name: 'root',
    type: 'directory',
    children: [],
  };

  for (const item of items) {
    // info 按 "/" 分割路径，过滤空段
    const segments = item.path.split('/').filter(Boolean);
    let current = root;

    // info 逐层遍历路径段，除最后一段外均为目录节点
    for (let i = 0; i < segments.length; i++) {
      const segment = segments[i];
      const isLast = i === segments.length - 1;

      if (isLast) {
        // info 叶节点：当前项本身
        current.children!.push({
          name: segment,
          type: 'item',
          path: item.path,
          status: item.status,
          chunkCount: item.chunkCount,
          itemId: item.id,
        });
      } else {
        // info 中间节点：查找或创建目录节点
        let dirNode = current.children!.find(
          (child) => child.type === 'directory' && child.name === segment,
        );
        if (!dirNode) {
          dirNode = {
            name: segment,
            type: 'directory',
            children: [],
          };
          current.children!.push(dirNode);
        }
        current = dirNode;
      }
    }
  }

  return root.children!;
}