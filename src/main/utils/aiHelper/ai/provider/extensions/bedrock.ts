// info AWS Bedrock Provider Extension
// info 托管 Claude / Llama 等模型，支持 Anthropic 工具调用与图像生成

import {
  type AmazonBedrockProviderSettings,
  createAmazonBedrock,
} from '@ai-sdk/amazon-bedrock';
import type { LanguageModelV3, ProviderV3 } from '@ai-sdk/provider';

import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';
import { withBedrockStreamGuard } from '../../../../aiRuntime/core/bedrockStreamGuardCore';

/** Bedrock Provider 可调用形态（语言模型入口需要附加断流守卫） */
interface CallableBedrockProvider {
  /** 直接以模型 id 创建语言模型 */
  (modelId: string): LanguageModelV3;
  /** 以模型 id 创建语言模型 */
  languageModel(modelId: string): LanguageModelV3;
}

/**
 * 创建带断流守卫的 Bedrock Provider。
 *
 * ConverseStream 在 messageStop 之前结束视为可重试失败，
 * 语言模型入口与直接调用入口统一附加守卫，其他模型入口原样透传。
 *
 * @param settings Bedrock Provider 设置
 * @returns 带断流守卫的 Provider 实例
 */
function createGuardedBedrock(settings?: AmazonBedrockProviderSettings): ProviderV3 {
  const provider = createAmazonBedrock(settings) as unknown as CallableBedrockProvider;

  return new Proxy(provider, {
    // info 直接以模型 id 调用时的守卫入口
    apply(target, thisArg, argArray) {
      const modelId = String(argArray[0] ?? '');
      return withBedrockStreamGuard(target(modelId));
    },
    get(target, property, receiver) {
      if (property === 'languageModel') {
        return (modelId: string) => withBedrockStreamGuard(target.languageModel(modelId));
      }
      const value = Reflect.get(target, property, receiver);
      // info 其余模型入口保持原实现与 this 绑定
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as unknown as ProviderV3;
}

// info Bedrock Extension 配置
// info 别名兼容 aws-bedrock / amazon-bedrock 命名
// info supportsImageGeneration 标记其支持 Anthropic 图像生成能力
export const BedrockExtension = ProviderExtension.create({
  name: 'bedrock',
  aliases: ['aws-bedrock', 'amazon-bedrock'] as const,
  supportsImageGeneration: true,
  create: createGuardedBedrock,
} as const satisfies ProviderExtensionConfig<AmazonBedrockProviderSettings, 'bedrock'>);

export type { AmazonBedrockProviderSettings };
