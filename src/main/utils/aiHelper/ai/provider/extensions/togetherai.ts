// info Together AI Provider Extension
// info 开源模型托管平台，支持 Chat 与图像生成

import {
  type TogetherAIProviderSettings,
  createTogetherAI,
} from '@ai-sdk/togetherai';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info TogetherAI Extension 配置
// info 别名兼容 together 命名
// info supportsImageGeneration 标记其支持 Flux 等图像模型
export const TogetherAIExtension = ProviderExtension.create({
  name: 'togetherai',
  aliases: ['together'] as const,
  supportsImageGeneration: true,
  create: createTogetherAI as unknown as (
    settings?: TogetherAIProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<TogetherAIProviderSettings, 'togetherai'>);

export type { TogetherAIProviderSettings };

