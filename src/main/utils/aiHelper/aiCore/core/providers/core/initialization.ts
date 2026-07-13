/**
 * 核心 Extension 定义和自动注册
 *  @cherrystudio/ai-core/src/core/providers/core/initialization.ts
 *
 * 定义 9 个核心 Extension 的配置（框架），具体实现在 F12 完成
 */

import { ProviderExtension } from './ProviderExtension';
import { extensionRegistry } from './ExtensionRegistry';
import type { ProviderExtensionConfig, ProviderVariant } from '../types';

// ============================================================================
// 核心 Extension 定义（框架占位，F12 填充具体 Provider 实现）
// ============================================================================

/**
 * OpenAI Extension
 * 使用 AI SDK 默认的 responses API
 * 变体: chat（使用 chat completion API）
 */
const OpenAIExtension = ProviderExtension.create({
  name: 'openai',
  aliases: ['openai-response'] as const,
  supportsImageGeneration: true,
  // TODO: F12 替换为 createOpenAI 的实际实现
  create: () => {
    throw new Error('F12: OpenAI provider create not yet implemented');
  },
  variants: [
    {
      suffix: 'chat',
      name: 'OpenAI Chat',
      // TODO: F12 添加 resolveModel: (provider, modelId) => provider.chat(modelId)
    } satisfies ProviderVariant,
  ] as const,
} as const satisfies ProviderExtensionConfig<
  Record<string, unknown>,
  'openai'
>);

/**
 * Anthropic Extension
 */
const AnthropicExtension = ProviderExtension.create({
  name: 'anthropic',
  aliases: ['claude'] as const,
  supportsImageGeneration: false,
  // TODO: F12 替换为 createAnthropic 的实际实现
  create: () => {
    throw new Error('F12: Anthropic provider create not yet implemented');
  },
} as const satisfies ProviderExtensionConfig<
  Record<string, unknown>,
  'anthropic'
>);

/**
 * Azure Extension
 * 默认使用 chat 模式，变体 responses 使用原生 responses API
 */
const AzureExtension = ProviderExtension.create({
  name: 'azure',
  aliases: ['azure-openai'] as const,
  supportsImageGeneration: true,
  // TODO: F12 替换为 createAzure 的实际实现
  create: () => {
    throw new Error('F12: Azure provider create not yet implemented');
  },
  variants: [
    {
      suffix: 'responses',
      name: 'Azure OpenAI Responses',
      // TODO: F12 添加 transform: (_provider, settings) => createAzure(settings)
    } satisfies ProviderVariant,
  ] as const,
} as const satisfies ProviderExtensionConfig<Record<string, unknown>, 'azure'>);

/**
 * Google (Gemini) Extension
 */
const GoogleExtension = ProviderExtension.create({
  name: 'google',
  aliases: ['google-ai', 'gemini', 'google-gemini'] as const,
  supportsImageGeneration: true,
  // TODO: F12 替换为 createGoogleGenerativeAI 的实际实现
  create: () => {
    throw new Error('F12: Google provider create not yet implemented');
  },
} as const satisfies ProviderExtensionConfig<
  Record<string, unknown>,
  'google'
>);

/**
 * xAI (Grok) Extension
 */
const XaiExtension = ProviderExtension.create({
  name: 'xai',
  aliases: ['grok'] as const,
  supportsImageGeneration: true,
  // TODO: F12 替换为 createXai 的实际实现
  create: () => {
    throw new Error('F12: xAI provider create not yet implemented');
  },
  variants: [
    {
      suffix: 'responses',
      name: 'xAI Responses',
      // TODO: F12 添加 resolveModel: (provider, modelId) => provider.responses(modelId)
    } satisfies ProviderVariant,
  ] as const,
} as const satisfies ProviderExtensionConfig<Record<string, unknown>, 'xai'>);

/**
 * DeepSeek Extension
 */
const DeepSeekExtension = ProviderExtension.create({
  name: 'deepseek',
  supportsImageGeneration: false,
  // TODO: F12 替换为 createDeepSeek 的实际实现
  create: () => {
    throw new Error('F12: DeepSeek provider create not yet implemented');
  },
} as const satisfies ProviderExtensionConfig<
  Record<string, unknown>,
  'deepseek'
>);

/**
 * OpenRouter Extension
 */
const OpenRouterExtension = ProviderExtension.create({
  name: 'openrouter',
  supportsImageGeneration: true,
  // TODO: F12 替换为 createOpenRouter 的实际实现
  create: () => {
    throw new Error('F12: OpenRouter provider create not yet implemented');
  },
} as const satisfies ProviderExtensionConfig<
  Record<string, unknown>,
  'openrouter'
>);

/**
 * OpenAI Compatible Extension
 * 兼容 OpenAI API 的自定义 provider
 */
const OpenAICompatibleExtension = ProviderExtension.create({
  name: 'openai-compatible',
  supportsImageGeneration: true,
  // TODO: F12 替换为 createOpenAICompatible 的实际实现
  create: () => {
    throw new Error(
      'F12: OpenAI Compatible provider create not yet implemented',
    );
  },
} as const satisfies ProviderExtensionConfig<
  Record<string, unknown>,
  'openai-compatible'
>);

/** CherryIn Extension (内部 Provider) */
const CherryInExtension = ProviderExtension.create({
  name: 'cherryin',
  supportsImageGeneration: true,
  // TODO: F12 替换为 createCherryIn 的实际实现
  create: () => {
    throw new Error('F12: CherryIn provider create not yet implemented');
  },
  variants: [
    {
      suffix: 'chat',
      name: 'CherryIn Chat',
      // TODO: F12 添加 transform 实现
    } satisfies ProviderVariant,
  ] as const,
} as const satisfies ProviderExtensionConfig<
  Record<string, unknown>,
  'cherryin'
>);

// ============================================================================
// 核心 Extension 列表
// ============================================================================

/**
 * 核心 provider extensions 列表
 * 注册到全局 registry 的扩展集合
 */
export const coreExtensions = [
  OpenAIExtension,
  AnthropicExtension,
  AzureExtension,
  GoogleExtension,
  XaiExtension,
  DeepSeekExtension,
  OpenRouterExtension,
  OpenAICompatibleExtension,
  CherryInExtension,
] as const;

// ============================================================================
// 自动注册（模块加载时执行）
// ============================================================================

// register() 是幂等操作 — HMR/重复导入安全
extensionRegistry.registerAll(coreExtensions);

// ============================================================================
// 辅助函数
// ============================================================================

/**
 * 检查是否有对应的 Provider Extension
 *
 * @param providerId - Provider ID
 * @returns 是否已注册
 */
export function hasProviderConfig(providerId: string): boolean {
  return extensionRegistry.has(providerId);
}
