// info memory__delete 内置工具 — 删除一条长期记忆
// info namespace 'memory', defer 'auto', applies 全 feature 可见

import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { MemoryService } from '../../memory/MemoryService';
import { catalogToolDesc } from './catalogToolDesc';

/** memory__delete 工具描述（目录覆盖优先） */
const MEMORY_DELETE_DESC = '删除一条长期记忆（用于清理过时或错误的记忆）';

// info memory__delete 输入 schema
const memoryDeleteSchema = z.object({
  id: z.string().describe('要删除的记忆 ID（从 memory__list 或 memory__search 获取）'),
});

export function createMemoryDeleteToolEntry(): ToolEntry {
  return {
    name: 'memory__delete',
    namespace: 'memory',
    description: catalogToolDesc('tool.memoryDelete', MEMORY_DELETE_DESC),
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: '删除一条长期记忆',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: memoryDeleteSchema as any,
      execute: async (input: z.infer<typeof memoryDeleteSchema>) => {
        try {
          const ok = await MemoryService.delete(input.id);
          return JSON.stringify({ deleted: ok, id: input.id });
        } catch (err) {
          return JSON.stringify({
            deleted: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    }),
  };
}
