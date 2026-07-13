// info 本地 Embedding Provider 注册管理
// info 模型下载完成后注册到 Provider 系统，移除时注销
// info  localEmbeddingRegistration.ts 实现

import { extensionRegistry } from '../../aiHelper/aiCore/core/providers/core/ExtensionRegistry';
import { ProviderExtension } from '../../aiHelper/aiCore/core/providers/core/ProviderExtension';
import { createLocalEmbeddingProvider } from '../../aiHelper/ai/provider/custom/localEmbedding/localEmbeddingProvider';
import { LOCAL_EMBEDDING_PROVIDER_ID } from '../../../../shared/localEmbeddingConstants';

// 幂等注册本地 Embedding Provider + Model
export async function registerLocalEmbeddingModel(): Promise<void> {
  if (!extensionRegistry.has(LOCAL_EMBEDDING_PROVIDER_ID)) {
    const extension = ProviderExtension.create({
      name: LOCAL_EMBEDDING_PROVIDER_ID,
      create: createLocalEmbeddingProvider as (
        s?: unknown,
      ) => import('@ai-sdk/provider').ProviderV3,
    });
    extensionRegistry.register(extension);
    // eslint-disable-next-line no-console
    console.log(
      '[LocalEmbeddingRegistration] registered local embedding provider',
    );
  }
}

// 注销本地 Embedding Provider + Model
export async function unregisterLocalEmbeddingModelIfUnused(): Promise<{
  removed: boolean;
}> {
  if (extensionRegistry.has(LOCAL_EMBEDDING_PROVIDER_ID)) {
    extensionRegistry.unregister(LOCAL_EMBEDDING_PROVIDER_ID);
    // eslint-disable-next-line no-console
    console.log(
      '[LocalEmbeddingRegistration] unregistered local embedding provider',
    );
  }
  return { removed: true };
}
