// info memory__list 内置工具 — 列出已沉淀的长期记忆
// info namespace 'memory', defer 'auto', applies 全 feature 可见
// info 支持按 namespace 过滤，纯 metadata 浏览

import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { MemoryService } from '../../memory/MemoryService';
import { MEMORY_NAMESPACES } from '../../memory/types';
import { catalogToolDesc } from './catalogToolDesc';

/** memory__list 工具描述（目录覆盖优先） */
const MEMORY_LIST_DESC = '浏览已沉淀的长期记忆列表，可按命名空间过滤';

// info memory__list 输入 schema
const memoryListSchema = z.object({
  namespace: z
    .enum(MEMORY_NAMESPACES as unknown as [string, ...string[]])
    .optional()
    .describe('限定命名空间；不传则列出所有'),
});

export function createMemoryListToolEntry(): ToolEntry {
  return {
    name: 'memory__list',
    namespace: 'memory',
    description: catalogToolDesc('tool.memoryList', MEMORY_LIST_DESC),
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: '浏览已沉淀的长期记忆',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: memoryListSchema as any,
      execute: async (input: z.infer<typeof memoryListSchema>) => {
        try {
          const items = await MemoryService.list(
            input.namespace as Parameters<typeof MemoryService.list>[0],
          );

          return JSON.stringify({
            count: items.length,
            items: items.map((item) => ({
              id: item.id,
              namespace: item.namespace,
              name: item.name,
              description: item.description,
              type: item.type,
              createdAt: item.createdAt,
            })),
          });
        } catch (err) {
          return JSON.stringify({
            items: [],
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    }),
  };
}
