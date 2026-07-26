// info Perplexity Provider Extension
// info 提供搜索增强的 LLM 服务

import {
  type PerplexityProviderSettings,
  createPerplexity,
} from '@ai-sdk/perplexity';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info Perplexity Extension 配置
// info 纯语言模型服务，不支持图像生成
export const PerplexityExtension = ProviderExtension.create({
  name: 'perplexity',
  aliases: [] as const,
  supportsImageGeneration: false,
  create: createPerplexity as unknown as (
    settings?: PerplexityProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<PerplexityProviderSettings, 'perplexity'>);

export type { PerplexityProviderSettings };

