// info 嵌入调用方解析：把模型引用解析为本地 Worker 或远程模型
import type { EmbeddingModelV2, EmbeddingModelV3 } from '@ai-sdk/provider';

import { createEmbeddingModel } from '../../../aiRuntime/core/modelFactory';
import { resolveRuntimeConfigForAccount } from '../../../aiRuntime/core/resolveAIAssistantRuntimeConfig';
import { initializeAiHelper } from '../../../aiHelper/ai/integration';
import type { AIAssistantRuntimeConfig } from '../../../aiRuntime/core/types';
import { aiLogger } from '../../../logger';
import { VectorModelStore } from '../../../nodeServer/store/ai/vectorModel';

// info 本地 Embedding provider 标识
const LOCAL_EMBEDDING_PROVIDER_KEY = 'local-embedding';

// info EmbeddingModel 联合类型
export type AnyEmbeddingModel = EmbeddingModelV2<string> | EmbeddingModelV3;

// info 嵌入调用方：本地 Worker 或远程模型
export type EmbeddingCaller =
  | { kind: 'local' }
  | { kind: 'remote'; model: AnyEmbeddingModel };

// info 检查本地 Embedding provider 是否已注册
async function isLocalEmbeddingRegistered(): Promise<boolean> {
  try {
    const { extensionRegistry } = await import('../../../aiHelper/aiCore/core/providers');
    return extensionRegistry.has(LOCAL_EMBEDDING_PROVIDER_KEY);
  } catch {
    return false;
  }
}

// info 运行时类型守卫：区分 V2 和 V3 嵌入模型（两者签名略有差异，需各自收窄）
export function isEmbeddingModelV3(model: AnyEmbeddingModel): model is EmbeddingModelV3 {
  return 'doEmbed' in model;
}

// info 把 provider 返回的向量统一转为 number[]
export function toNumberVector(value: number[] | Float32Array): number[] {
  return Array.isArray(value) ? value : Array.from(value);
}

// info 协议映射：VectorModelProtocol → apiProtocol
function mapProtocolToApiProtocol(
  protocol: string,
): 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'google-gemini' {
  switch (protocol) {
    case 'cohere':
      return 'openai-completions';
    case 'custom':
      return 'openai-completions';
    case 'openai-compatible':
    default:
      return 'openai-completions';
  }
}

// info 从 VectorModelStore 回退构造向量模型
async function buildVectorModel(
  providerKey: string,
  modelId: string,
): Promise<AnyEmbeddingModel | null> {
  // info 从 VectorModelStore 查找匹配的模型配置
  const allModels = await VectorModelStore.queryAll();
  const vectorModel = allModels.find(
    (m) =>
      m.provider === providerKey &&
      m.modelId === modelId &&
      (m.purpose === 'embedding' || m.purpose === 'both'),
  );

  if (!vectorModel) {
    aiLogger.warn(
      `[EmbeddingService] 未找到 Provider 账户或向量模型: "${providerKey}"`,
    );
    return null;
  }

  // info capabilities 为可选字段，embedding 不需要 contextWindow/supportsTools 等，故不传
  const embedConfig: AIAssistantRuntimeConfig = {
    providerKey: vectorModel.provider,
    accountId: `vector-model-${vectorModel.id}`,
    vendorId: vectorModel.provider,
    modelId: vectorModel.modelId,
    modelRef: `${vectorModel.provider}/${vectorModel.modelId}`,
    baseUrl: vectorModel.baseUrl,
    apiKey: vectorModel.apiKey,
    apiProtocol: mapProtocolToApiProtocol(vectorModel.protocol),
    headers: {} as Record<string, string>,
  };

  return createEmbeddingModel(embedConfig);
}

// info 解析模型引用为调用方；无效引用或未配置时返回 null
export async function resolveCaller(
  providerKey: string,
  modelId: string,
): Promise<EmbeddingCaller | null> {
  // info 本地 Embedding 路由：仅当 provider 已注册时才路由本地
  if (providerKey === LOCAL_EMBEDDING_PROVIDER_KEY) {
    // info 应用重启后 AI 运行时可能尚未初始化，先补齐 Provider Extension 注册
    initializeAiHelper();
    if (!(await isLocalEmbeddingRegistered())) {
      aiLogger.warn(
        `[EmbeddingService] 本地 Embedding provider 未注册，无法使用 "${providerKey}/${modelId}"`,
      );
      return null;
    }
    return { kind: 'local' };
  }

  // info 查找 provider 账户配置
  const runConfig = await resolveRuntimeConfigForAccount(providerKey);
  if (!runConfig) {
    const vectorModel = await buildVectorModel(providerKey, modelId);
    return vectorModel ? { kind: 'remote', model: vectorModel } : null;
  }

  // info 覆盖 modelId 为 embedding 模型
  return {
    kind: 'remote',
    model: createEmbeddingModel({ ...runConfig, modelId }),
  };
}
