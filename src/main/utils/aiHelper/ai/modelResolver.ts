// info 模型解析器桥接
// info 桥接现有 AIAssistantRuntimeConfig 与新的 ProviderExtension 系统
// info 提供从 config 创建 LanguageModelV3 的能力（通过 ExtensionRegistry）
// info 当前为集成就绪状态，ProviderExtension 注册表在 AiRuntimeCore 初始化时自动注册
// info 后续 F14 阶段将完成 modelFactory 到 ProviderExtension 的完整切换

import type { LanguageModelV3 } from '@ai-sdk/provider';

import { extensionRegistry } from '../aiCore/core/providers/core/ExtensionRegistry';
import { resolveAiSdkProviderId } from './provider/aiSdkProviderId';
import { buildProviderConfig } from './provider/config';

import type { AIAssistantRuntimeConfig } from '../../aiRuntime/core/types';
import { aiLogger } from '../../logger';

// info 尝试使用新的 ProviderExtension 系统创建 LanguageModel
// info 如果 provider 不支持则返回 null，调用方回退到原有模型工厂
export async function tryCreateModelFromExtension(
  config: AIAssistantRuntimeConfig,
): Promise<LanguageModelV3 | null> {
  const providerId = resolveAISDKProviderId(config);

  if (!providerId) {
    aiLogger.info(
      `[modelResolver] 无法解析 Provider ID: vendorId=${config.vendorId}, apiProtocol=${config.apiProtocol}`,
    );
    return null;
  }

  // info 从 ExtensionRegistry 查找已注册的 ProviderExtension
  // info 支持 name 和别名查找
  const provider = extensionRegistry.get(providerId);
  if (!provider) {
    aiLogger.info(
      `[modelResolver] ProviderExtension 未注册: ${providerId}`,
    );
    return null;
  }

  try {
    // info 构建 ProviderConfig 并创建 Provider 实例
    const providerConfig = buildProviderConfig(config);
    const providerInstance = await provider.createProvider(providerConfig.settings);

    // info 创建 LanguageModel
    if (typeof (providerInstance as Record<string, unknown>)?.languageModel === 'function') {
      const languageModel = (providerInstance as Record<string, unknown>).languageModel as (
        modelId: string,
      ) => LanguageModelV3;
      return languageModel(config.modelId);
    }

    // info 如果 provider 支持直接调用（如 createOpenAI 返回一个 callable）
    if (typeof providerInstance === 'function') {
      return (providerInstance as (modelId: string) => LanguageModelV3)(config.modelId);
    }

    aiLogger.warn(
      `[modelResolver] Provider 实例不支持 languageModel: ${providerId}`,
    );
    return null;
  } catch (error) {
    aiLogger.error(
      `[modelResolver] 创建 Provider 实例失败: ${providerId}, error=${String(error)}`,
    );
    return null;
  }
}

// info 将 apiProtocol + vendorId 映射到 AI SDK Provider ID
function resolveAISDKProviderId(config: AIAssistantRuntimeConfig): string | null {
  // info 使用 resolveAiSdkProviderId 进行映射
  const providerId = resolveAiSdkProviderId(config.apiProtocol, config.vendorId);
  return providerId || null;
}

// info 检查 Provider ID 是否在 ExtensionRegistry 中已注册
export function isProviderRegistered(providerId: string): boolean {
  return extensionRegistry.has(providerId);
}

// info 获取所有已注册的 Provider ID 列表
export function getRegisteredProviderIds(): string[] {
  return extensionRegistry.getAllProviderIds();
}

// info 获取 ExtensionRegistry 实例（供调试使用）
export function getExtensionRegistry() {
  return extensionRegistry;
}
