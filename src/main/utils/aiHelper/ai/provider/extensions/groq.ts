// info Groq Provider Extension
// info 提供超快推理速度的云端 AI 服务

import { type GroqProviderSettings, createGroq } from '@ai-sdk/groq';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info Groq Extension 配置
// info 纯语言模型服务，不支持图像生成
export const GroqExtension = ProviderExtension.create({
  name: 'groq',
  aliases: [] as const,
  supportsImageGeneration: false,
  create: createGroq as unknown as (
    settings?: GroqProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<GroqProviderSettings, 'groq'>);

export type { GroqProviderSettings };

