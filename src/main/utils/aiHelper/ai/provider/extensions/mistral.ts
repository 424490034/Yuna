// info Mistral AI Provider Extension
// info 提供 Mistral 系列模型（含函数调用与多语言能力）

import {
  type MistralProviderSettings,
  createMistral,
} from '@ai-sdk/mistral';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info Mistral Extension 配置
// info 纯语言模型服务，不支持图像生成
export const MistralExtension = ProviderExtension.create({
  name: 'mistral',
  aliases: [] as const,
  supportsImageGeneration: false,
  create: createMistral as unknown as (
    settings?: MistralProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<MistralProviderSettings, 'mistral'>);

export type { MistralProviderSettings };

