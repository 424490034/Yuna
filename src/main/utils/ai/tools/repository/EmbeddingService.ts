// info 嵌入服务：将文本查询转换为向量，用于知识库语义搜索
import { embedMany } from 'ai';
import type { EmbeddingModelV2, EmbeddingModelV3 } from '@ai-sdk/provider';

import { createEmbeddingModel } from '../../../aiRuntime/core/modelFactory';
import {
  resolveRuntimeConfigForAccount,
} from '../../../aiRuntime/core/resolveAIAssistantRuntimeConfig';
import { aiLogger } from '../../../logger';

// info EmbeddingModel 联合类型
type AnyEmbeddingModel = EmbeddingModelV2<string> | EmbeddingModelV3;

// info 嵌入服务类
class EmbeddingServiceClass {
  // info 根据 embeddingModelId 和配置生成文本嵌入向量
  // info embeddingModelId 格式: "providerKey/modelId"，如 "openai/text-embedding-3-small"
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
      const modelId = embeddingModelId.slice(sepIndex + 1);

      // info 查找 provider 账户配置
      const runConfig = await resolveRuntimeConfigForAccount(providerKey);
      if (!runConfig) {
        aiLogger.warn(
          `[EmbeddingService] 未找到 Provider 账户: "${providerKey}"`,
        );
        return null;
      }

      // info 覆盖 modelId 为 embedding 模型
      const embedConfig = {
        ...runConfig,
        modelId,
      };

      // info 创建嵌入模型
      const embeddingModel = createEmbeddingModel(embedConfig);

      // info 调用 AI SDK embedMany 生成向量
      const result = await embedMany({
        model: embeddingModel as AnyEmbeddingModel,
        values: [text],
      });

      if (!result.embeddings || result.embeddings.length === 0) {
        aiLogger.warn('[EmbeddingService] embedMany 返回空结果');
        return null;
      }

      return result.embeddings[0] as number[];
    } catch (error) {
      aiLogger.error(
        `[EmbeddingService] 生成嵌入向量失败: ${String(error)}`,
      );
      return null;
    }
  }
}

// info 导出单例
export const EmbeddingService = new EmbeddingServiceClass();
