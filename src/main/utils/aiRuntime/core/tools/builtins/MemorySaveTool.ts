// info memory__save 内置工具 — 沉淀一条长期记忆到本地文件
// info namespace 'memory', defer 'auto', applies 全 feature 可见

import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { MemoryService } from '../../memory/MemoryService';
import { MEMORY_NAMESPACES } from '../../memory/types';
import { catalogToolDesc } from './catalogToolDesc';

/** memory__save 工具描述（目录覆盖优先） */
const MEMORY_SAVE_DESC = '沉淀一条长期记忆到本地文件，跨会话保留。用于记录用户偏好、项目事实、行为反馈等';

// info memory__save 输入 schema
const memorySaveSchema = z.object({
  namespace: z
    .enum(MEMORY_NAMESPACES as unknown as [string, ...string[]])
    .describe('记忆作用域；global=所有场景可见，其余仅对应 feature 可见'),
  name: z
    .string()
    .min(1)
    .max(80)
    .describe('简短标识，kebab-case 格式，如 prefers-pnpm'),
  description: z
    .string()
    .min(1)
    .max(200)
    .describe('一句话说明，给未来的 agent 看，用于判断相关性'),
  type: z
    .enum(['user', 'feedback', 'project', 'reference'])
    .describe(
      'user=用户偏好, feedback=行为纠正, project=项目事实, reference=参考资料',
    ),
  body: z
    .string()
    .min(1)
    .max(2000)
    .describe('正文细节，超过 2000 字符会被截断'),
});

export function createMemorySaveToolEntry(): ToolEntry {
  return {
    name: 'memory__save',
    namespace: 'memory',
    description: catalogToolDesc('tool.memorySave', MEMORY_SAVE_DESC),
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description: '沉淀一条长期记忆到本地文件，跨会话保留',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: memorySaveSchema as any,
      execute: async (input: z.infer<typeof memorySaveSchema>) => {
        try {
          const item = await MemoryService.save({
            namespace: input.namespace as Parameters<typeof MemoryService.save>[0]['namespace'],
            name: input.name,
            description: input.description,
            type: input.type,
            body: input.body,
          });

          if (!item) {
            return JSON.stringify({ saved: false, reason: 'save failed' });
          }

          return JSON.stringify({
            saved: true,
            id: item.id,
            name: item.name,
            namespace: item.namespace,
          });
        } catch (err) {
          return JSON.stringify({
            saved: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    }),
  };
}
