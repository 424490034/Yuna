// info 图像生成工具共享类型定义
// info 与 cherry-studio 的 src/shared/ai/generateImageTool.ts 对齐
// info 定义图像生成工具的输出结构

import * as z from 'zod';

// info 图像生成工具名称
export const GENERATE_IMAGE_TOOL_NAME = 'generate_image';

// info 图像生成输出项 Schema
export const generateImageOutputItemSchema = z.object({
  id: z.string().describe('File entry id of the generated image.'),
  name: z.string().describe('File name of the generated image.'),
});

// info 图像生成输出 Schema
export const generateImageOutputSchema = z.array(generateImageOutputItemSchema);

export type GenerateImageOutputItem = z.infer<typeof generateImageOutputItemSchema>;
export type GenerateImageOutput = z.infer<typeof generateImageOutputSchema>;