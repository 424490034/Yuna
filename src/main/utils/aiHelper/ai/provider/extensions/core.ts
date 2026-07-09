// info 核心 Provider Extension 注册
// info 将 AI SDK 的 17 个 Provider 工厂函数注册为 ProviderExtension

import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAzure } from '@ai-sdk/azure';
import { createAmazonBedrock } from '@ai-sdk/amazon-bedrock';
import { createVertex } from '@ai-sdk/google-vertex/edge';
import { createVertexAnthropic } from '@ai-sdk/google-vertex/anthropic/edge';
import { createGateway } from '@ai-sdk/gateway';
import { createGroq } from '@ai-sdk/groq';
import { createMistral } from '@ai-sdk/mistral';
import { createXai } from '@ai-sdk/xai';
import { createCerebras } from '@ai-sdk/cerebras';
import { createTogetherAI } from '@ai-sdk/togetherai';
import { createPerplexity } from '@ai-sdk/perplexity';
import { createHuggingFace } from '@ai-sdk/huggingface';
import { createCohere } from '@ai-sdk/cohere';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info 核心 Provider Extension 列表（17 个）
// info 使用 ProviderExtension.create 从 AI SDK 工厂函数注册
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const coreExtensions: ProviderExtension<any, any>[] = [
  // info 1. OpenAI — 默认使用 Chat Completions API
  ProviderExtension.create({
    name: 'openai',
    aliases: ['oai'] as const,
    create: createOpenAI as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 2. Anthropic Claude — 使用 Messages API
  ProviderExtension.create({
    name: 'anthropic',
    aliases: ['claude'] as const,
    create: createAnthropic as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 3. Google Gemini — 使用 Google AI Studio API
  ProviderExtension.create({
    name: 'google',
    aliases: ['gemini', 'google-ai', 'google-gemini'] as const,
    create: createGoogleGenerativeAI as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 4. Azure OpenAI
  ProviderExtension.create({
    name: 'azure',
    aliases: ['azure-openai'] as const,
    create: createAzure as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 5. AWS Bedrock
  ProviderExtension.create({
    name: 'bedrock',
    aliases: ['aws-bedrock', 'amazon-bedrock'] as const,
    create: createAmazonBedrock as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 6. Google Vertex AI（Edge 运行时）
  ProviderExtension.create({
    name: 'google-vertex',
    aliases: ['vertexai'] as const,
    create: createVertex as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 7. Google Vertex Anthropic（Claude on Vertex，Edge 运行时）
  ProviderExtension.create({
    name: 'google-vertex-anthropic',
    aliases: [] as const,
    create: createVertexAnthropic as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 8. Vercel AI Gateway
  ProviderExtension.create({
    name: 'gateway',
    aliases: [] as const,
    create: createGateway as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 9. Groq — 超快推理
  ProviderExtension.create({
    name: 'groq',
    aliases: [] as const,
    create: createGroq as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 10. Mistral
  ProviderExtension.create({
    name: 'mistral',
    aliases: [] as const,
    create: createMistral as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 11. xAI（Grok）
  ProviderExtension.create({
    name: 'xai',
    aliases: ['grok'] as const,
    create: createXai as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 12. Cerebras — 超快推理
  ProviderExtension.create({
    name: 'cerebras',
    aliases: [] as const,
    create: createCerebras as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 13. TogetherAI
  ProviderExtension.create({
    name: 'togetherai',
    aliases: ['together'] as const,
    create: createTogetherAI as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 14. Perplexity — 搜索增强 LLM
  ProviderExtension.create({
    name: 'perplexity',
    aliases: [] as const,
    create: createPerplexity as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 15. HuggingFace 推断端点
  ProviderExtension.create({
    name: 'huggingface',
    aliases: [] as const,
    create: createHuggingFace as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 16. Cohere
  ProviderExtension.create({
    name: 'cohere',
    aliases: [] as const,
    create: createCohere as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 17. OpenAI Compatible（兜底，需要 settings 参数）
  ProviderExtension.create({
    name: 'openai-compatible',
    aliases: [] as const,
    create: (settings?: unknown) => {
      if (!settings) {
        throw new Error('OpenAI Compatible provider requires settings');
      }
      return createOpenAICompatible(
        settings as Parameters<typeof createOpenAICompatible>[0]
      ) as unknown as ProviderV3;
    },
  } satisfies ProviderExtensionConfig),
];
