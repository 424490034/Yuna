// info 本地 Embedding Provider 注册管理
// info 模型下载完成后注册到 Provider 系统，移除时注销
// info  localEmbeddingRegistration.ts 实现

import { extensionRegistry } from '../../aiHelper/aiCore/core/providers/core/ExtensionRegistry';
import { ProviderExtension } from '../../aiHelper/aiCore/core/providers/core/ProviderExtension';
import { createLocalEmbeddingProvider } from '../../aiHelper/ai/provider/custom/localEmbedding/localEmbeddingProvider';
import { LOCAL_EMBEDDING_PROVIDER_ID, LOCAL_EMBEDDING_UNIQUE_MODEL_ID } from '../../../../shared/localEmbeddingConstants';
import { AIKnowledgeStore } from '../../nodeServer/store/ai/knowledge';
import { aiLogger } from '../../logger';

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
    aiLogger.info(
      '[LocalEmbeddingRegistration] registered local embedding provider',
    );
  }
}

// 注销本地 Embedding Provider + Model
// 先检查是否有知识库引用了本地 Embedding 模型，有引用则保留注册不删除
export async function unregisterLocalEmbeddingModelIfUnused(): Promise<{
  removed: boolean;
}> {
  // 查询知识库表，检查是否有 KB 的 embeddingModelId 指向本地模型
  try {
    const result = await AIKnowledgeStore.querySql<{ id: number }>({
      name: AIKnowledgeStore.modelKey,
      where: ['embeddingModelId', '=', LOCAL_EMBEDDING_UNIQUE_MODEL_ID],
      page: 1,
      pageSize: 1,
    });
    if (result.list.length > 0) {
      aiLogger.info(
        '[LocalEmbeddingRegistration] kept registration — local embedding model still in use by a knowledge base',
      );
      return { removed: false };
    }
  } catch (err) {
    // 查询失败时保守处理：不删除，保留注册
    aiLogger.warn(
      '[LocalEmbeddingRegistration] failed to check KB references, keeping registration',
      err,
    );
    return { removed: false };
  }

  if (extensionRegistry.has(LOCAL_EMBEDDING_PROVIDER_ID)) {
    extensionRegistry.unregister(LOCAL_EMBEDDING_PROVIDER_ID);
    aiLogger.info(
      '[LocalEmbeddingRegistration] unregistered local embedding provider',
    );
  }
  return { removed: true };
}
