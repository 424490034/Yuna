/**
 * agentCapabilityToolSchemas — Agent 能力工具入参 schema
 *
 * 口径：与工具执行器共享同一份 zod 定义，避免描述与校验漂移。
 */

import { z } from 'zod';

/** 音频转写入参 */
export const transcribeInputSchema = z.object({
  path: z.string().min(1).describe('Workspace-relative or absolute audio file path.'),
  language: z.enum(['auto', 'zh', 'en']).optional(),
});

/** 语音合成入参 */
export const speakInputSchema = z.object({
  text: z.string().min(1),
  play: z.boolean().optional().describe('Play the synthesized wav immediately.'),
});

/** OCR 入参 */
export const ocrInputSchema = z.object({
  path: z.string().min(1).describe('Workspace-relative or absolute image or PDF path.'),
});

/** 语义检索入参 */
export const semanticSearchInputSchema = z.object({
  query: z.string().min(1),
  limit: z.number().int().min(1).max(20).optional(),
});
