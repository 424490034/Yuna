// info HuggingFace Provider Extension
// info 提供 HuggingFace Inference API 访问开源模型

import {
  type HuggingFaceProviderSettings,
  createHuggingFace,
} from '@ai-sdk/huggingface';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info HuggingFace Extension 配置
// info 别名兼容 hf / hugging-face 命名
// info supportsImageGeneration 标记其支持部分图像模型
export const HuggingFaceExtension = ProviderExtension.create({
  name: 'huggingface',
  aliases: ['hf', 'hugging-face'] as const,
  supportsImageGeneration: true,
  create: createHuggingFace as unknown as (
    settings?: HuggingFaceProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<HuggingFaceProviderSettings, 'huggingface'>);

export type { HuggingFaceProviderSettings };

