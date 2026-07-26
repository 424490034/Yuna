/**
 * @jest-environment node
 */
// info 标准独立 Provider Extension 测试
// info 覆盖 bedrock / cerebras / groq / huggingface / mistral / perplexity / togetherai / vertexAnthropic
// info 验证扩展配置（name、aliases、supportsImageGeneration）与 Registry 注册行为

import { ExtensionRegistry } from '../../../aiCore/core/providers/core/ExtensionRegistry';

import {
  BedrockExtension,
  CerebrasExtension,
  GroqExtension,
  HuggingFaceExtension,
  MistralExtension,
  PerplexityExtension,
  TogetherAIExtension,
  GoogleVertexAnthropicExtension,
  standardProviderExtensions,
} from '../extensions/standardProviders';

// info 创建空 Registry 辅助函数
function createRegistry(): ExtensionRegistry {
  return new ExtensionRegistry();
}

// info 标准扩展元数据期望表
const EXTENSION_EXPECTATIONS = {
  bedrock: {
    ext: BedrockExtension,
    aliases: ['aws-bedrock', 'amazon-bedrock'],
    supportsImageGeneration: true,
  },
  cerebras: {
    ext: CerebrasExtension,
    aliases: [],
    supportsImageGeneration: false,
  },
  groq: {
    ext: GroqExtension,
    aliases: [],
    supportsImageGeneration: false,
  },
  huggingface: {
    ext: HuggingFaceExtension,
    aliases: ['hf', 'hugging-face'],
    supportsImageGeneration: true,
  },
  mistral: {
    ext: MistralExtension,
    aliases: [],
    supportsImageGeneration: false,
  },
  perplexity: {
    ext: PerplexityExtension,
    aliases: [],
    supportsImageGeneration: false,
  },
  togetherai: {
    ext: TogetherAIExtension,
    aliases: ['together'],
    supportsImageGeneration: true,
  },
  'google-vertex-anthropic': {
    ext: GoogleVertexAnthropicExtension,
    aliases: ['vertexai-anthropic'],
    supportsImageGeneration: true,
  },
} as const;

describe('standardProviderExtensions 聚合列表', () => {
  it('包含 8 个独立扩展', () => {
    expect(standardProviderExtensions).toHaveLength(8);
  });

  it('每个扩展 name 唯一', () => {
    const names = standardProviderExtensions.map((ext) => ext.config.name);
    const uniqueNames = new Set(names);
    expect(uniqueNames.size).toBe(names.length);
  });
});

// info 对每个扩展进行参数化测试
Object.entries(EXTENSION_EXPECTATIONS).forEach(
  ([providerName, { ext, aliases, supportsImageGeneration }]) => {
    describe(`${providerName} Extension`, () => {
      it('config.name 与期望一致', () => {
        expect(ext.config.name).toBe(providerName);
      });

      it(`supportsImageGeneration 为 ${supportsImageGeneration}`, () => {
        expect(ext.config.supportsImageGeneration).toBe(supportsImageGeneration);
      });

      it('aliases 与期望一致', () => {
        expect(ext.config.aliases ?? []).toEqual(
          [...aliases],
        );
      });

      it('create 工厂函数存在', () => {
        expect(typeof ext.config.create).toBe('function');
      });

      it('getProviderIds 包含 name 与所有别名', () => {
        const ids = ext.getProviderIds();
        expect(ids).toContain(providerName);
        for (const alias of aliases) {
          expect(ids).toContain(alias);
        }
      });

      it('hasProviderId 识别 name 与别名', () => {
        expect(ext.hasProviderId(providerName)).toBe(true);
        for (const alias of aliases) {
          expect(ext.hasProviderId(alias)).toBe(true);
        }
      });

      it('注册到 Registry 后可通过 name 与别名查询', () => {
        const registry = createRegistry();
        registry.register(ext);

        expect(registry.has(providerName)).toBe(true);
        for (const alias of aliases) {
          expect(registry.has(alias)).toBe(true);
        }

        // info 别名解析指向同一 Extension（仅有别名时校验）
        const byName = registry.get(providerName);
        expect(byName).toBeDefined();
        if (aliases.length > 0) {
          const firstAlias: string = aliases[0] as string;
          const byFirstAlias = registry.get(firstAlias);
          expect(byFirstAlias).toBe(byName);
        }
      });

      it('幂等注册不抛错', () => {
        const registry = createRegistry();
        expect(() => registry.register(ext)).not.toThrow();
        expect(() => registry.register(ext)).not.toThrow();
        expect(registry.getAll()).toHaveLength(1);
      });
    });
  },
);

describe('standardProviderExtensions 整体注册', () => {
  it('全部注册后 getAllProviderIds 包含所有 name 与别名', () => {
    const registry = createRegistry();
    registry.registerAll(standardProviderExtensions);

    const allIds = registry.getAllProviderIds();
    const expectedIds = Object.entries(EXTENSION_EXPECTATIONS).flatMap(
      ([name, { aliases }]) => [name, ...aliases],
    );

    for (const id of expectedIds) {
      expect(allIds).toContain(id);
    }
  });

  it('全部注册后 registry 共有 8 个扩展', () => {
    const registry = createRegistry();
    registry.registerAll(standardProviderExtensions);
    expect(registry.getAll()).toHaveLength(8);
  });
});
