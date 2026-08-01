// info AI 工具类型定义
// info 与 cherry-studio 的 src/shared/ai/tool.ts 对齐
// info 定义工具审批、来源、基本工具描述符等跨进程类型

import * as z from 'zod';

// info 工具审批模式
export const ToolApprovalSchema = z.enum(['auto', 'prompt']);
// info 工具来源
export const ToolOriginSchema = z.enum(['builtin', 'mcp', 'internal']);

// info 工具基本描述符
export const ToolSchema = z.strictObject({
  // info UI 键和回写值
  id: z.string(),
  // info 工具名称
  name: z.string(),
  // info 工具描述
  description: z.string().optional(),
  // info 工具来源
  origin: ToolOriginSchema,
  // info 审批模式
  approval: ToolApprovalSchema,
  // info 来源 ID
  sourceId: z.string().optional(),
  // info 来源名称
  sourceName: z.string().optional(),
});

export type Tool = z.infer<typeof ToolSchema>;
export type ToolApproval = z.infer<typeof ToolApprovalSchema>;
export type ToolOrigin = z.infer<typeof ToolOriginSchema>;