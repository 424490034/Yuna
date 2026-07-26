// info 核心 Provider Extension 注册
// info 将 AI SDK 的 17 个 Provider 工厂函数注册为 ProviderExtension
// info 其中 8 个标准 provider 拆分到独立文件维护，通过 standardProviders 聚合引入

import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createAzure } from '@ai-sdk/azure';
import { createVertex } from '@ai-sdk/google-vertex/edge';
import { createGateway } from '@ai-sdk/gateway';
import { createXai } from '@ai-sdk/xai';
import { createCohere } from '@ai-sdk/cohere';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

// info 标准独立 Provider 扩展（8 个，每个一个文件）
import {
  BedrockExtension,
  CerebrasExtension,
  GroqExtension,
  HuggingFaceExtension,
  MistralExtension,
  PerplexityExtension,
  TogetherAIExtension,
  GoogleVertexAnthropicExtension,
} from './standardProviders';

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

  // info 5. AWS Bedrock（独立文件 extensions/bedrock.ts）
  BedrockExtension,

  // info 6. Google Vertex AI（Edge 运行时）
  ProviderExtension.create({
    name: 'google-vertex',
    aliases: ['vertexai'] as const,
    create: createVertex as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 7. Google Vertex Anthropic（独立文件 extensions/vertexAnthropic.ts）
  GoogleVertexAnthropicExtension,

  // info 8. Vercel AI Gateway
  ProviderExtension.create({
    name: 'gateway',
    aliases: [] as const,
    create: createGateway as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 9. Groq — 超快推理（独立文件 extensions/groq.ts）
  GroqExtension,

  // info 10. Mistral（独立文件 extensions/mistral.ts）
  MistralExtension,

  // info 11. xAI（Grok）
  ProviderExtension.create({
    name: 'xai',
    aliases: ['grok'] as const,
    create: createXai as unknown as (s?: unknown) => ProviderV3,
  } satisfies ProviderExtensionConfig),

  // info 12. Cerebras — 超快推理（独立文件 extensions/cerebras.ts）
  CerebrasExtension,

  // info 13. TogetherAI（独立文件 extensions/togetherai.ts）
  TogetherAIExtension,

  // info 14. Perplexity — 搜索增强 LLM（独立文件 extensions/perplexity.ts）
  PerplexityExtension,

  // info 15. HuggingFace 推断端点（独立文件 extensions/huggingface.ts）
  HuggingFaceExtension,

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
