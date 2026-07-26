// info generateImageTool - 图像生成工具的 schema 定义
// info 提供 prompt/size/model 等参数的 Zod 校验
// info buildGenerateImageSchema() 构建运行时工具契约

import { z } from 'zod';

// info 单次生成最多引用的输入图片数量
const MAX_INPUT_IMAGES = 1;

// info 提示词字段：1-4000 字符，trim 后非空
const GENERATE_IMAGE_PROMPT_FIELD = z
  .string()
  .trim()
  .min(1)
  .max(4000)
  .describe(
    'Vivid, self-contained description of the image to produce. Include subject, style, composition, and mood.',
  );

// info 图像生成工具输入类型
export type GenerateImageToolInput = {
  // info 生成提示词
  prompt: string;
  // info 编辑模式下的输入图片引用（URL 或 data URI），省略表示纯生成
  image_ids?: string[] | null;
  // info 图像尺寸，如 "1024x1024"
  size?: string;
  // info 模型覆盖（不传则使用全局配置的 imageModelId）
  model?: string;
};

// info 尺寸校验正则：WIDTHxHEIGHT
const SIZE_REGEX = /^\d+x\d+$/i;

// info 构建图像生成工具的运行时 schema
// info 与外部 provider-registry 无关，使用简化契约
export function buildGenerateImageSchema(): z.ZodObject<
  Record<string, z.ZodType>
> {
  // info image_ids：编辑模式下传入的引用图片
  const imageIds = z
    .array(z.string().trim().min(1))
    .min(1)
    .max(MAX_INPUT_IMAGES)
    .describe(
      'Image reference (URL or data URI) to edit or use as a base. Omit to generate a new image.',
    );

  return z
    .object({
      // info 必填的提示词
      prompt: GENERATE_IMAGE_PROMPT_FIELD,
      // info 可选尺寸，格式 WIDTHxHEIGHT
      size: z
        .string()
        .regex(SIZE_REGEX, 'expected WIDTHxHEIGHT')
        .optional()
        .describe('Image size as WIDTHxHEIGHT, e.g. 1024x1024.'),
      // info 可选模型覆盖
      model: z
        .string()
        .optional()
        .describe('Model override; omit to use the configured painting model.'),
      // info 可选输入图片引用
      image_ids: imageIds.optional(),
    })
    .strict();
}

// info 兜底 schema（无模型能力块时使用）
export const generateImageInputSchema = buildGenerateImageSchema();

// info 限制输入图片 ID 数量到上限
export function limitGenerateImageInputIds(
  imageIds: readonly string[],
): string[] {
  return imageIds.slice(0, MAX_INPUT_IMAGES);
}

