// info Cerebras Provider Extension
// info 提供超快推理速度的云端 AI 服务

import {
  type CerebrasProviderSettings,
  createCerebras,
} from '@ai-sdk/cerebras';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info Cerebras Extension 配置
// info 纯语言模型服务，不支持图像生成
export const CerebrasExtension = ProviderExtension.create({
  name: 'cerebras',
  aliases: [] as const,
  supportsImageGeneration: false,
  create: createCerebras as unknown as (
    settings?: CerebrasProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<CerebrasProviderSettings, 'cerebras'>);

export type { CerebrasProviderSettings };

