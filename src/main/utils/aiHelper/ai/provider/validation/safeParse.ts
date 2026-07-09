// info Zod 验证工具 — 验证 IPC 入参
// info 提供运行时参数安全解析能力

import { z } from 'zod';

// info Provider 配置验证 Schema
// info 用于验证创建 Provider 时的入参
export const providerConfigSchema = z.object({
  apiKey: z.string().min(1, 'API Key 不能为空'),
  baseURL: z.string().url('Base URL 格式不正确').optional(),
  modelId: z.string().min(1, '模型 ID 不能为空'),
});

// info 流式对话参数验证 Schema
export const streamChatParamsSchema = z.object({
  providerId: z.string(),
  modelId: z.string(),
  messages: z.array(z.any()),
  maxTokens: z.number().optional(),
  temperature: z.number().min(0).max(2).optional(),
});

// info 安全解析工具函数
// info 使用 Zod Schema 验证未知数据，返回统一的结果格式
export function safeParseSchema<T>(
  schema: z.ZodSchema<T>,
  data: unknown
): { success: true; data: T } | { success: false; error: string } {
  const result = schema.safeParse(data);
  if (result.success) {
    return { success: true, data: result.data };
  }
  return { success: false, error: result.error.message };
}
