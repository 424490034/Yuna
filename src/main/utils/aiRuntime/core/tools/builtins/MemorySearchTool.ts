// info memory__search 内置工具 — 关键词检索已沉淀的长期记忆
// info namespace 'memory', defer 'auto', applies 全 feature 可见
// info 返回 hits 不含 body 正文（仅 name/description/type/score），避免 token 爆炸

import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { MemoryService } from '../../memory/MemoryService';
import { MEMORY_NAMESPACES, RECALL_DEFAULTS } from '../../memory/types';

// info memory__search 输入 schema
const memorySearchSchema = z.object({
  query: z.string().min(2).describe('关键词检索查询文本'),
  namespaces: z
    .array(z.enum(MEMORY_NAMESPACES as unknown as [string, ...string[]]))
    .optional()
    .describe('限定命名空间；不传则搜索 global'),
  topK: z
    .number()
    .int()
    .min(1)
    .max(10)
    .default(RECALL_DEFAULTS.topK)
    .describe('返回结果数量'),
});

import { catalogToolDesc } from './catalogToolDesc';

/** memory__search 工具描述（目录覆盖优先） */
const MEMORY_SEARCH_DESC = '关键词检索已沉淀的长期记忆，返回相关记忆的名称和描述';

export function createMemorySearchToolEntry(): ToolEntry {
  return {
    name: 'memory__search',
    namespace: 'memory',
    description: catalogToolDesc('tool.memorySearch', MEMORY_SEARCH_DESC),
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: '关键词检索长期记忆',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: memorySearchSchema as any,
      execute: async (input: z.infer<typeof memorySearchSchema>) => {
        try {
          const ns = (input.namespaces ?? ['global']) as Parameters<
            typeof MemoryService.search
          >[1];
          const hits = await MemoryService.search(input.query, ns, input.topK);

          return JSON.stringify({
            count: hits.length,
            hits: hits.map((h: (typeof hits)[number]) => ({
              id: h.id,
              namespace: h.namespace,
              name: h.name,
              description: h.description,
              type: h.type,
              score: Number(h.score.toFixed(3)),
            })),
          });
        } catch (err) {
          return JSON.stringify({
            hits: [],
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    }),
  };
}
