import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { reindexItem, reindexBase } from '../../../../ai/tools/repository/ReindexService';
import { catalogToolDesc } from './catalogToolDesc';

/** kb__manage 工具描述（目录覆盖优先） */
const KB_MANAGE_DESC = '管理知识库内容（添加文件/删除文档/刷新索引），需要用户审批';

// info 管理操作成功输出类型
interface KbManageSuccessOutput {
  action: string;
  success: boolean;
  message: string;
}

// info 错误输出类型
interface KbManageErrorOutput {
  error: string;
}

// info 创建 kb__manage 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
// info 审批门控为 true（需用户确认）
export function createKbManageToolEntry(): ToolEntry {
  // info 定义管理参数 schema
  const manageSchema = z.object({
    action: z.enum(['add', 'delete', 'refresh']).describe('操作类型：添加/删除/刷新'),
    knowledgeBaseId: z.number().int().describe('知识库ID'),
    itemId: z.string().optional().describe('知识项ID（delete/refresh 时需要）'),
    filePath: z.string().optional().describe('文件路径（add 时需要，相对知识库根目录）'),
  });

  return {
    name: 'kb__manage',
    namespace: 'kb',
    description: catalogToolDesc('tool.kbManage', KB_MANAGE_DESC),
    defer: 'auto',
    applies: (scope) => scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: KB_MANAGE_DESC,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: manageSchema as any,
      execute: async (input: {
        action: 'add' | 'delete' | 'refresh';
        knowledgeBaseId: number;
        itemId?: string;
        filePath?: string;
      }): Promise<string> => {
        try {
          const { action, knowledgeBaseId, itemId, filePath } = input;

          // info 获取知识库详情
          const base = await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
          if (!base) {
            return JSON.stringify({ error: `未找到ID为 ${knowledgeBaseId} 的知识库` });
          }

          switch (action) {
            case 'add': {
              // info 添加文件到知识库
              if (!filePath) {
                return JSON.stringify({ error: 'add 操作需要 filePath 参数' });
              }

              const fullPath = `${base.rootPath}/${filePath}`;
              const fileName = filePath.split('/').pop() || filePath;

              // info 创建知识项记录
              const now = Date.now();
              const item = await AIKnowledgeStore.createItem({
                baseId: knowledgeBaseId,
                type: 'file',
                path: fullPath,
                name: fileName,
                status: 'idle',
                chunkCount: 0,
                createdAt: now,
                updatedAt: now,
              });

              // info 触发重新索引
              await reindexItem(base, item.id, fullPath);

              aiLogger.info(`[kb__manage] 添加成功: ${fileName} → itemId=${item.id}`);

              const output: KbManageSuccessOutput = {
                action: 'add',
                success: true,
                message: `文件 ${fileName} 已添加并索引，itemId=${item.id}`,
              };
              return JSON.stringify(output);
            }

            case 'delete': {
              // info 删除知识项
              if (!itemId) {
                return JSON.stringify({ error: 'delete 操作需要 itemId 参数' });
              }

              const item = await AIKnowledgeStore.getItemById(itemId);
              if (!item || item.baseId !== knowledgeBaseId) {
                return JSON.stringify({ error: '知识项不存在或不属于该知识库' });
              }

              await AIKnowledgeStore.deleteItem(itemId);

              aiLogger.info(`[kb__manage] 删除成功: itemId=${itemId}`);

              const output: KbManageSuccessOutput = {
                action: 'delete',
                success: true,
                message: `知识项 ${item.name} 已删除`,
              };
              return JSON.stringify(output);
            }

            case 'refresh': {
              // info 刷新索引
              if (itemId) {
                // info 刷新单个知识项
                const item = await AIKnowledgeStore.getItemById(itemId);
                if (!item || item.baseId !== knowledgeBaseId) {
                  return JSON.stringify({ error: '知识项不存在或不属于该知识库' });
                }

                await reindexItem(base, itemId, item.path);

                aiLogger.info(`[kb__manage] 刷新成功: itemId=${itemId}`);

                const output: KbManageSuccessOutput = {
                  action: 'refresh',
                  success: true,
                  message: `知识项 ${item.name} 已重新索引`,
                };
                return JSON.stringify(output);
              } else {
                // info 刷新整个知识库
                await reindexBase(knowledgeBaseId);

                aiLogger.info(`[kb__manage] 全库刷新成功: kbId=${knowledgeBaseId}`);

                const output: KbManageSuccessOutput = {
                  action: 'refresh',
                  success: true,
                  message: `知识库 ${base.name} 已全部重新索引`,
                };
                return JSON.stringify(output);
              }
            }

            default:
              return JSON.stringify({ error: `未知操作: ${action}` });
          }
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          aiLogger.error(`[kb__manage] 操作失败: ${errorMsg}`);

          const output: KbManageErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}
