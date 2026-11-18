// info PaintingTool - AI SDK 图像生成工具
// info 使用 dynamicTool() 包装 painting 核心为 AI SDK 工具
// info 受 scope.paintingModel 和 scope.enableGenerateImage 双门控
// info 工具执行后调用 paintingModelOutput 转换结果为模型可见输出

import * as os from 'node:os';
import * as path from 'node:path';

import { dynamicTool } from 'ai';
import { buildGenerateImageSchema, type GenerateImageToolInput } from '../generateImageTool';
import {
  GENERATE_IMAGE_DESCRIPTION,
  generateImageFromPrompt,
  isPaintingError,
  paintingModelOutput,
  type ConfiguredPaintingModel,
  type PaintingFile,
  type PaintingResult,
} from '../painting';
import type { ToolEntry } from '../types';
import { GENERATE_IMAGE_TOOL_NAME } from '../../../../../../shared/ai/generateImageTool';
import { persistGeneratedImage } from '../../../ide/chat/generatedImageStoreService';

// info 重新导出共享常量，保持向后兼容
export { GENERATE_IMAGE_TOOL_NAME };

// info 生成图片落盘目录（系统临时目录，避免污染工作区）
function generatedImageDir(): string {
  return path.join(os.tmpdir(), 'yuna-generated-images');
}

// info 生成结果落盘：按文件头识别格式并原子写入，失败只记录原因不中断生成
async function persistPaintingFiles(files: readonly PaintingFile[]): Promise<PaintingFile[]> {
  const dir = generatedImageDir();
  const stamp = Date.now();
  await Promise.all(
    files.map(async (file, index) => {
      const result = await persistGeneratedImage({
        source: file.url,
        dir,
        id: `image-${stamp}-${index + 1}`,
      });
      if (result.ok) {
        file.path = result.path;
      } else {
        file.saveError = result.detail;
      }
    }),
  );
  return [...files];
}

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
      const result =
        configuredModel === undefined
          ? await generateImageFromPrompt(parsed, abortSignal)
          : await generateImageFromPrompt(parsed, abortSignal, configuredModel);
      // info 成功生成后把结果落到本地临时目录，模型可直接用路径继续处理
      if (!isPaintingError(result)) {
        return persistPaintingFiles(result);
      }
      return result;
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

