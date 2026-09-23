import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { catalogToolDesc } from './catalogToolDesc';

/** kb__read 工具描述（目录覆盖优先） */
const KB_READ_DESC = '分页读取知识库文档内容（8000 字/页），支持关键词过滤';

// info 分页读取结果类型
interface KbReadSuccessOutput {
  itemId: string;
  itemName: string;
  page: number;
  totalPages: number;
  content: string;
  hasNext: boolean;
}

// info 错误输出类型
interface KbReadErrorOutput {
  error: string;
}

// info 每页最大字符数（约 8000 字）
const CHARS_PER_PAGE = 8000;

// info 创建 kb__read 内置工具的 ToolEntry
// info 命名空间 'kb'，defer: 'auto'，适用于 Desktop/System
export function createKbReadToolEntry(): ToolEntry {
  // info 定义读取参数 schema
  const readSchema = z.object({
    knowledgeBaseId: z.number().int().describe('知识库ID'),
    itemId: z.string().describe('知识项ID（从 kb__search 或 kb__list 获取）'),
    page: z.number().int().min(1).default(1).describe('页码，从1开始'),
    grep: z.string().optional().describe('可选的关键词过滤，仅返回包含此关键词的内容'),
  });

  return {
    name: 'kb__read',
    namespace: 'kb',
    description: catalogToolDesc('tool.kbRead', KB_READ_DESC),
    defer: 'auto',
    applies: (scope) => scope.featureType === 'desktop' || scope.featureType === 'system',
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: KB_READ_DESC,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: readSchema as any,
      execute: async (input: {
        knowledgeBaseId: number;
        itemId: string;
        page: number;
        grep?: string;
      }): Promise<string> => {
        try {
          const { knowledgeBaseId, itemId, page, grep } = input;

          // info 获取知识项
          const item = await AIKnowledgeStore.getItemById(itemId);
          if (!item) {
            return JSON.stringify({ error: `未找到知识项: ${itemId}` });
          }

          // info 校验知识项归属
          if (item.baseId !== knowledgeBaseId) {
            return JSON.stringify({ error: '知识项不属于指定的知识库' });
          }

          // info 获取所有分块
          const chunks = await AIKnowledgeStore.getChunksByItemId(itemId);
          if (chunks.length === 0) {
            return JSON.stringify({ error: '该知识项没有内容' });
          }

          // info 拼接完整文本
          let fullContent = chunks.map((c) => c.content).join('\n\n');

          // info 可选 grep 过滤
          if (grep) {
            const lines = fullContent.split('\n');
            const filtered = lines.filter((line) =>
              line.toLowerCase().includes(grep.toLowerCase()),
            );
            fullContent = filtered.join('\n');
          }

          // info 分页
          const totalPages = Math.max(1, Math.ceil(fullContent.length / CHARS_PER_PAGE));
          const currentPage = Math.min(page, totalPages);
          const startIndex = (currentPage - 1) * CHARS_PER_PAGE;
          const pageContent = fullContent.slice(startIndex, startIndex + CHARS_PER_PAGE);

          aiLogger.info(
            `[kb__read] 读取成功: itemId=${itemId}, page=${currentPage}/${totalPages}`,
          );

          const output: KbReadSuccessOutput = {
            itemId,
            itemName: item.name,
            page: currentPage,
            totalPages,
            content: pageContent,
            hasNext: currentPage < totalPages,
          };
          return JSON.stringify(output);
        } catch (error) {
          const errorMsg = error instanceof Error ? error.message : String(error);
          aiLogger.error(`[kb__read] 读取失败: ${errorMsg}`);

          const output: KbReadErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}
