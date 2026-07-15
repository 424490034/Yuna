// info 注册所有 Provider Extension 到 extensionRegistry
// info 应用级扩展注册入口，模块加载时调用一次
// info 幂等操作 — 支持 HMR 和重复导入

import type { ProviderV3 } from '@ai-sdk/provider';

import { extensionRegistry } from '../../../aiCore/core/providers/core/ExtensionRegistry';
import { ProviderExtension } from '../../../aiCore/core/providers/core/ProviderExtension';
import type { ProviderExtensionConfig } from '../../../aiCore/core/providers/types';

import { coreExtensions } from './core';

// info 自定义 Provider create 函数导入
import { createSiliconProvider } from '../custom/silicon';
import { createZhipuProvider } from '../custom/zhipu';
import { createDashScopeProvider } from '../custom/dashScope';
import { createPpioProvider } from '../custom/ppio';
import { createModelscopeProvider } from '../custom/modelscope';
import { createAihubmixProvider } from '../custom/aihubmix';
import { createNewApiProvider } from '../custom/newapi';
import { createDmxapiProvider } from '../custom/dmxapi';
import { createOvmsProvider } from '../custom/ovms';
import { createLocalEmbeddingProvider } from '../custom/localEmbedding/localEmbeddingProvider';

// info 是否已初始化标志
let _initialized = false;

// info 硅基流动 (SiliconFlow) Extension
const SiliconExtension = ProviderExtension.create({
  name: 'silicon',
  aliases: ['siliconflow'] as const,
  create: createSiliconProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info 智谱 AI (Zhipu) Extension
const ZhipuExtension = ProviderExtension.create({
  name: 'zhipu',
  aliases: ['zai', 'glm'] as const,
  create: createZhipuProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info 阿里百炼 (DashScope) Extension
const DashScopeExtension = ProviderExtension.create({
  name: 'dashscope',
  aliases: ['bailian'] as const,
  create: createDashScopeProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info 派欧算力云 (PPIO) Extension
const PpioExtension = ProviderExtension.create({
  name: 'ppio',
  create: createPpioProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info 魔搭 (ModelScope) Extension
const ModelscopeExtension = ProviderExtension.create({
  name: 'modelscope',
  create: createModelscopeProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info AiHubMix Extension
const AiHubMixExtension = ProviderExtension.create({
  name: 'aihubmix',
  create: createAihubmixProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info NewAPI Extension
const NewApiExtension = ProviderExtension.create({
  name: 'newapi',
  aliases: ['new-api', 'o3'] as const,
  create: createNewApiProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info DMXAPI Extension
const DmxapiExtension = ProviderExtension.create({
  name: 'dmxapi',
  create: createDmxapiProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info OVMS Extension
const OvmsExtension = ProviderExtension.create({
  name: 'ovms',
  create: createOvmsProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info 本地 Embedding Extension（仅 embedding 能力，无 HTTP 端点）
const LocalEmbeddingExtension = ProviderExtension.create({
  name: 'local-embedding',
  create: createLocalEmbeddingProvider as (s?: unknown) => ProviderV3,
} satisfies ProviderExtensionConfig);

// info 应用级扩展列表（自定义 Provider）
export const appExtensions = [
  SiliconExtension,
  ZhipuExtension,
  DashScopeExtension,
  PpioExtension,
  ModelscopeExtension,
  AiHubMixExtension,
  NewApiExtension,
  DmxapiExtension,
  OvmsExtension,
  LocalEmbeddingExtension,
] as const;

// info 初始化所有 Provider Extension
// info 遍历 coreExtensions + appExtensions 并注册到全局 extensionRegistry
export function initializeProviderExtensions(): void {
  if (_initialized) {
    return;
  }
  _initialized = true;

  // info 注册核心扩展（17 个，幂等操作）
  for (const ext of coreExtensions) {
    if (!extensionRegistry.has(ext.config.name as string)) {
      extensionRegistry.register(ext);
    }
  }

  // info 注册应用级扩展（9 个，幂等操作）
  for (const ext of appExtensions) {
    if (!extensionRegistry.has(ext.config.name as string)) {
      extensionRegistry.register(ext);
    }
  }
}

export { coreExtensions };
