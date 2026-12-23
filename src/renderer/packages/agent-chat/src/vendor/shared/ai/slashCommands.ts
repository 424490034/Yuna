// info 斜杠命令共享类型定义
// info 定义斜杠命令的基本结构

import * as z from 'zod';

// info 斜杠命令 Schema
export const SlashCommandSchema = z.strictObject({
  command: z.string(),
  description: z.string().optional(),
});

export type SlashCommand = z.infer<typeof SlashCommandSchema>;