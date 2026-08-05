// info PaintingTool - AI SDK 图像生成工具
// info 使用 dynamicTool() 包装 painting 核心为 AI SDK 工具
// info 受 scope.paintingModel 和 scope.enableGenerateImage 双门控
// info 工具执行后调用 paintingModelOutput 转换结果为模型可见输出

import { dynamicTool } from 'ai';
import { buildGenerateImageSchema, type GenerateImageToolInput } from '../generateImageTool';
import {
  GENERATE_IMAGE_DESCRIPTION,
  generateImageFromPrompt,
  paintingModelOutput,
  type PaintingResult,
  type ConfiguredPaintingModel,
} from '../painting';
import type { ToolEntry } from '../types';
import { GENERATE_IMAGE_TOOL_NAME } from '../../../../../../shared/ai/generateImageTool';

// info 重新导出共享常量，保持向后兼容
export { GENERATE_IMAGE_TOOL_NAME };

// info 构建图像生成工具实例
// info configuredModel 传入时使用指定模型，否则运行时解析全局配置
function buildGenerateImageTool(configuredModel?: ConfiguredPaintingModel) {
  const inputSchema = buildGenerateImageSchema();
  return dynamicTool({
    description: GENERATE_IMAGE_DESCRIPTION,
    inputSchema,
    execute: async (input, options) => {
      // info 解析输入并调用核心生成逻辑
      const parsed = inputSchema.parse(input) as GenerateImageToolInput;
      const abortSignal = options?.abortSignal;
      return configuredModel === undefined
        ? generateImageFromPrompt(parsed, abortSignal)
        : generateImageFromPrompt(parsed, abortSignal, configuredModel);
    },
    toModelOutput: ({ output }) => paintingModelOutput(output as PaintingResult),
  });
}

// info 兜底工具实例（无预绑定模型，运行时解析）
const fallbackGenerateImageTool = buildGenerateImageTool();

// info 创建图像生成工具的 ToolEntry
// info 双门控：scope.paintingModel（全局配置了绘画模型）+ scope.enableGenerateImage（用户启用）
export function createGenerateImageToolEntry(): ToolEntry {
  return {
    name: GENERATE_IMAGE_TOOL_NAME,
    namespace: 'media',
    description: 'Generate an image from a text prompt',
    defer: 'auto',
    tool: fallbackGenerateImageTool,
    // info 双门控：无模型无法生成，无用户启用开关不应提供图像生成
    // info 优先读扁平 enableGenerateImage（全局模式），兼容 assistant.settings 兜底
    applies: (scope) =>
      Boolean(scope.paintingModel) &&
      (Boolean(scope.enableGenerateImage) ||
        Boolean(scope.assistant?.settings?.enableGenerateImage)),
  };
}

export type { GenerateImageToolInput };
export type GenerateImageToolOutput = PaintingResult;

