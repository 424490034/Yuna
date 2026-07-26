// info Google Vertex AI 上的 Anthropic Provider Extension
// info 通过 Vertex AI 调用 Claude 模型（GCP 鉴权）

import {
  type GoogleVertexAnthropicProviderSettings,
  createVertexAnthropic,
} from '@ai-sdk/google-vertex/anthropic/edge';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info Google Vertex Anthropic Extension 配置
// info 使用 Anthropic 专属 settings 类型（含 Claude 相关字段）
// info supportsImageGeneration 标记 Claude 图像生成能力
export const GoogleVertexAnthropicExtension = ProviderExtension.create({
  name: 'google-vertex-anthropic',
  aliases: ['vertexai-anthropic'] as const,
  supportsImageGeneration: true,
  create: createVertexAnthropic as unknown as (
    settings?: GoogleVertexAnthropicProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<GoogleVertexAnthropicProviderSettings, 'google-vertex-anthropic'>);

export type { GoogleVertexAnthropicProviderSettings };

