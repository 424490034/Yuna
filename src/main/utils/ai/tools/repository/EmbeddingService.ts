// info 嵌入服务：将文本查询转换为向量，用于知识库语义搜索
import type { EmbeddingModelV2, EmbeddingModelV3 } from '@ai-sdk/provider';

import { createEmbeddingModel } from '../../../aiRuntime/core/modelFactory';
import {
  resolveRuntimeConfigForAccount,
} from '../../../aiRuntime/core/resolveAIAssistantRuntimeConfig';
import { initializeAiHelper } from '../../../aiHelper/ai/integration';
import type { AIAssistantRuntimeConfig } from '../../../aiRuntime/core/types';
import { aiLogger } from '../../../logger';
import { VectorModelStore } from '../../../nodeServer/store/ai/vectorModel';

// info 本地 Embedding provider 标识
const LOCAL_EMBEDDING_PROVIDER_KEY = 'local-embedding';

// info 检查本地 Embedding provider 是否已注册
async function isLocalEmbeddingRegistered(): Promise<boolean> {
  try {
    const { extensionRegistry } = await import('../../../aiHelper/aiCore/core/providers');
    return extensionRegistry.has(LOCAL_EMBEDDING_PROVIDER_KEY);
  } catch {
    return false;
  }
}

// info EmbeddingModel 联合类型
type AnyEmbeddingModel = EmbeddingModelV2<string> | EmbeddingModelV3;

// info 运行时类型守卫：区分 V2 和 V3 嵌入模型
function isEmbeddingModelV3(model: AnyEmbeddingModel): model is EmbeddingModelV3 {
  return 'doEmbed' in model;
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

// info 嵌入服务类
class EmbeddingServiceClass {
  // info 根据 embeddingModelId 和配置生成文本嵌入向量
  // info embeddingModelId 格式: "providerKey/modelId"，如 "openai/text-embedding-3-small"
  // info 本地 Embedding 格式: "local-embedding/qwen3-embedding-0.6b-onnx"
  async generateEmbedding(
    embeddingModelId: string,
    text: string,
  ): Promise<number[] | null> {
    try {
      // info 解析 modelRef 获取 providerKey
      const sepIndex = embeddingModelId.indexOf('/');
      if (sepIndex <= 0 || sepIndex >= embeddingModelId.length - 1) {
        aiLogger.warn(
          `[EmbeddingService] 无效的 embeddingModelId 格式: "${embeddingModelId}"`,
        );
        return null;
      }

      const providerKey = embeddingModelId.slice(0, sepIndex);

      // info 本地 Embedding 路由：仅当 provider 已注册时才路由本地
      if (providerKey === LOCAL_EMBEDDING_PROVIDER_KEY) {
        // info 应用重启后 AI 运行时可能尚未初始化，先补齐 Provider Extension 注册
        initializeAiHelper();
        if (!(await isLocalEmbeddingRegistered())) {
          aiLogger.warn(
            `[EmbeddingService] 本地 Embedding provider 未注册，无法使用 "${embeddingModelId}"`,
          );
          return null;
        }
        return this.generateLocalEmbedding(text);
      }

      const modelId = embeddingModelId.slice(sepIndex + 1);

      // info 查找 provider 账户配置
      const runConfig = await resolveRuntimeConfigForAccount(providerKey);

      // info 如果 provider 账户未配置，尝试从 VectorModelStore 回退
      if (!runConfig) {
        return this.generateEmbeddingFromVectorModelStore(providerKey, modelId, text);
      }

      // info 覆盖 modelId 为 embedding 模型
      const embedConfig = {
        ...runConfig,
        modelId,
      };

      // info 创建嵌入模型
      const embeddingModel = createEmbeddingModel(embedConfig);

      // info 使用类型守卫区分 V2/V3 并调用 doEmbed
      let result: { embeddings: Array<number[] | Float32Array> };
      if (isEmbeddingModelV3(embeddingModel)) {
        result = await embeddingModel.doEmbed({ values: [text] });
      } else {
        // info V2 模型兼容
        result = await embeddingModel.doEmbed({ values: [text] });
      }

      if (!result.embeddings || result.embeddings.length === 0) {
        aiLogger.warn('[EmbeddingService] doEmbed 返回空结果');
        return null;
      }

      // info 处理嵌入结果（适配不同返回格式）
      const embeddings = result.embeddings;
      const vector = Array.isArray(embeddings[0])
        ? new Float32Array(embeddings[0] as number[])
        : embeddings[0] instanceof Float32Array
          ? embeddings[0] as Float32Array
          : new Float32Array(Object.values(embeddings[0] as object));

      return Array.from(vector);
    } catch (error) {
      aiLogger.error(
        `[EmbeddingService] 生成嵌入向量失败: ${String(error)}`,
      );
      return null;
    }
  }

  // info 从 VectorModelStore 回退查找并生成嵌入向量
  private async generateEmbeddingFromVectorModelStore(
    providerKey: string,
    modelId: string,
    text: string,
  ): Promise<number[] | null> {
    try {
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

      // info 使用 VectorModelStore 中的配置构造运行时配置
      // info capabilities 为可选字段，embedding 不需要 contextWindow/supportsTools 等，故不传
      const apiProtocol = mapProtocolToApiProtocol(vectorModel.protocol);
      const embedConfig: AIAssistantRuntimeConfig = {
        providerKey: vectorModel.provider,
        accountId: `vector-model-${vectorModel.id}`,
        vendorId: vectorModel.provider,
        modelId: vectorModel.modelId,
        modelRef: `${vectorModel.provider}/${vectorModel.modelId}`,
        baseUrl: vectorModel.baseUrl,
        apiKey: vectorModel.apiKey,
        apiProtocol,
        headers: {} as Record<string, string>,
      };

      // info 创建嵌入模型
      const embeddingModel = createEmbeddingModel(embedConfig);

      // info 调用 doEmbed
      let result: { embeddings: Array<number[] | Float32Array> };
      if (isEmbeddingModelV3(embeddingModel)) {
        result = await embeddingModel.doEmbed({ values: [text] });
      } else {
        result = await embeddingModel.doEmbed({ values: [text] });
      }

      if (!result.embeddings || result.embeddings.length === 0) {
        aiLogger.warn('[EmbeddingService] doEmbed 返回空结果');
        return null;
      }

      // info 处理嵌入结果
      const embeddings = result.embeddings;
      const vector = Array.isArray(embeddings[0])
        ? new Float32Array(embeddings[0] as number[])
        : embeddings[0] instanceof Float32Array
          ? embeddings[0] as Float32Array
          : new Float32Array(Object.values(embeddings[0] as object));

      return Array.from(vector);
    } catch (error) {
      aiLogger.error(
        `[EmbeddingService] 从 VectorModelStore 生成嵌入向量失败: ${String(error)}`,
      );
      return null;
    }
  }

  // info 使用本地模型生成嵌入向量
  private async generateLocalEmbedding(text: string): Promise<number[] | null> {
    try {
      const { embedTexts } = await import('../../../aiRuntime/inference/localEmbeddingProvider');
      const results = await embedTexts([text]);
      return results[0] ?? null;
    } catch (error) {
      aiLogger.error(`[EmbeddingService] 本地嵌入生成失败: ${String(error)}`);
      return null;
    }
  }
}

// info 导出单例
export const EmbeddingService = new EmbeddingServiceClass();