// info painting - 图像生成核心，运行时无关
// info 为 generate_image 工具提供统一入口：解析配置 -> 调用图像生成服务 -> 返回结构化结果
// info 失败时返回 { error } 而非抛出（保证代理循环不中断），取消信号则原样抛出

import { aiLogger } from '../../../logger';
import { AIControlModel } from '../../../nodeServer/store/ai/control';
import { aiImageAgent } from '../../../ai/aiImage';
import { type GenerateImageToolInput, limitGenerateImageInputIds } from './generateImageTool';

// info 图像生成工具描述（模型可见）
export const GENERATE_IMAGE_DESCRIPTION = `Generate or edit an image using the user's configured painting model.

Use this when:
- The user asks you to draw, paint, illustrate, or generate an image, picture, logo, or icon.
- The user asks you to modify a previously generated image and provides its reference URL.

Notes:
- Describe the desired image or edit vividly in the prompt.
- Pass image_ids only when editing or using existing images as references.
- Generation can take 10-60 seconds.
- Requires a painting model configured in Settings. If none is set this returns a
  configuration note - tell the user instead of retrying.`;

// info 生成的图像文件
export interface PaintingFile {
  // info 图像 URL（由生成服务返回）
  url: string;
  // info 本地落盘路径（成功落盘时提供）
  path?: string;
  // info 落盘失败原因（失败时提供）
  saveError?: string;
}

// info 成功时返回图像文件数组
export type GenerateImageOutput = PaintingFile[];

// info 错误结果
export interface PaintingError {
  // info 模型可见的错误提示
  error: string;
}

// info 完整结果：成功或错误
export type PaintingResult = GenerateImageOutput | PaintingError;

// info 临时性失败（provider/网络抖动），重试可能成功
export const PAINTING_ERROR_NOTE =
  'Image generation failed (provider error); retry or inform the user.';

// info 永久性失败：未配置绘画模型，重试无法成功
export const PAINTING_MODEL_NOT_CONFIGURED_NOTE =
  'No painting model is configured. Tell the user to pick one in Settings; do not retry - it cannot succeed until then.';

// info 输入图片读取失败
export const PAINTING_INPUT_IMAGE_ERROR_NOTE =
  'One or more image references could not be read. Ask the user for valid image URLs.';

// info 判断结果是否为错误
export function isPaintingError(output: PaintingResult): output is PaintingError {
  // info 成功始终是数组，错误对象是唯一的非数组形态
  return !Array.isArray(output);
}

// info 将结果投影为模型可见输出：错误渲染提示文本，成功渲染一行摘要
export function paintingModelOutput(output: PaintingResult): {
  type: 'text';
  value: string;
} {
  if (isPaintingError(output)) {
    return { type: 'text', value: output.error };
  }

  // info 空数组提示
  if (output.length === 0) {
    return { type: 'text', value: 'Image generation returned no images.' };
  }

  // info 列出所有生成的图像 URL 与本地落盘位置
  const list = output
    .map((file) => {
      if (file.path) {
        return `${file.url}（本地：${file.path}）`;
      }
      if (file.saveError) {
        return `${file.url}（落盘失败：${file.saveError}）`;
      }
      return file.url;
    })
    .join(', ');
  return {
    type: 'text',
    value: `Generated ${output.length} image(s): ${list}`,
  };
}

// info 已配置的绘画模型信息
export interface ConfiguredPaintingModel {
  // info 模型 ID
  modelId: string;
}

// info 解析当前配置的绘画模型
// info 从 AIControlModel 读取 imageModelId，未配置时返回 null
export function resolveConfiguredPaintingModel(): ConfiguredPaintingModel | null {
  const config = AIControlModel.query();
  const modelId = config.imageModelId;
  if (!modelId) return null;
  return { modelId };
}

// info 判断错误是否为取消信号导致的 AbortError
function isAbortError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'AbortError') return true;
  if (err instanceof Error && err.name === 'AbortError') return true;
  if (err instanceof Error && err.message === 'download cancelled') return true;
  return false;
}

// info 根据输入判断生成模式：有 image_ids 为编辑，否则为生成
function hasInputImages(input: GenerateImageToolInput): boolean {
  return Boolean(input.image_ids && input.image_ids.length > 0);
}

// info 从提示词生成图像
// info 流程：解析配置模型 -> 调用图像生成服务 -> 返回 URL 列表
// info 失败返回 { error }（模型可见），取消信号原样抛出
export async function generateImageFromPrompt(
  input: GenerateImageToolInput,
  signal?: AbortSignal,
  configuredModel: ConfiguredPaintingModel | null = resolveConfiguredPaintingModel(),
): Promise<PaintingResult> {
  // info 未配置绘画模型
  if (!configuredModel) {
    return { error: PAINTING_MODEL_NOT_CONFIGURED_NOTE };
  }

  // info 提取输入图片引用（编辑模式）
  let inputImages: string[] | undefined;
  if (hasInputImages(input)) {
    const ids = limitGenerateImageInputIds(input.image_ids ?? []);
    try {
      // info 直接将 image_ids 作为图片 URL 使用
      inputImages = await Promise.all(
        ids.map(async (id) => {
          // info 校验非空字符串
          if (!id.trim()) {
            throw new Error('empty image reference');
          }
          return id;
        }),
      );
    } catch (error) {
      // info 取消信号：原样抛出
      if (signal?.aborted || isAbortError(error)) throw error;
      aiLogger.warn(
        `[painting] Failed to resolve input images: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { error: PAINTING_INPUT_IMAGE_ERROR_NOTE };
    }
  }

  // info 调用图像生成服务
  try {
    const model = input.model ?? configuredModel.modelId;
    const urls = await aiImageAgent.generateImage(
      input.prompt,
      { model, size: input.size },
      inputImages,
    );

    // info 无结果时返回错误提示
    if (!urls || urls.length === 0) {
      aiLogger.warn(
        `[painting] generateImage returned no URLs: prompt=${input.prompt.slice(0, 100)}`,
      );
      return { error: PAINTING_ERROR_NOTE };
    }

    // info 转换为 PaintingFile 格式
    return urls.map((url) => ({ url }));
  } catch (error) {
    // info 取消信号：原样抛出，不包装为错误
    if (signal?.aborted || isAbortError(error)) throw error;
    aiLogger.error(
      `[painting] generateImage failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    return { error: PAINTING_ERROR_NOTE };
  }
}

