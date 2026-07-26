// info AWS Bedrock Provider Extension
// info 托管 Claude / Llama 等模型，支持 Anthropic 工具调用与图像生成

import {
  type AmazonBedrockProviderSettings,
  createAmazonBedrock,
} from '@ai-sdk/amazon-bedrock';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info Bedrock Extension 配置
// info 别名兼容 aws-bedrock / amazon-bedrock 命名
// info supportsImageGeneration 标记其支持 Anthropic 图像生成能力
export const BedrockExtension = ProviderExtension.create({
  name: 'bedrock',
  aliases: ['aws-bedrock', 'amazon-bedrock'] as const,
  supportsImageGeneration: true,
  create: createAmazonBedrock as unknown as (
    settings?: AmazonBedrockProviderSettings,
  ) => ProviderV3,
} as const satisfies ProviderExtensionConfig<AmazonBedrockProviderSettings, 'bedrock'>);

export type { AmazonBedrockProviderSettings };

