// info 知识库 Rerank 精排服务（可选阶段）
import { rerank } from 'ai';
import type { RerankingModelV3 } from '@ai-sdk/provider';

import { createRerankModel } from '../../../aiRuntime/core/modelFactory';
import {
  resolveRuntimeConfigForAccount,
} from '../../../aiRuntime/core/resolveAIAssistantRuntimeConfig';
import { aiLogger } from '../../../logger';

// info Rerank 结果（含降级标记）
interface RerankResult {
  results: Array<{ index: number; score: number }>;
  rerankApplied: boolean;
  message?: string;
}

// info 知识库 Rerank 精排服务
export class KnowledgeRerankService {
  // info 执行 rerank 精排
  // info 未配置 rerank 模型时，返回原始排序
  // info modelId 格式: "providerKey/modelId"，如 "cohere/rerank-v2"
  async rerank(
    query: string,
    documents: Array<{ content: string; index: number }>,
    modelId?: string,
  ): Promise<RerankResult> {
    // info 无 rerank 模型时跳过精排，返回原始排序
    if (!modelId) {
      return {
        results: documents.map((_, i) => ({ index: i, score: 1.0 })),
        rerankApplied: false,
        message: 'Rerank 模型未配置，使用原始排序',
      };
    }

    try {
      // info 解析 modelRef 获取 providerKey 和 modelName
      const sepIndex = modelId.indexOf('/');
      if (sepIndex <= 0 || sepIndex >= modelId.length - 1) {
        aiLogger.warn(
          `[KnowledgeRerankService] 无效的 modelId 格式: "${modelId}"`,
        );
        return {
          results: documents.map((_, i) => ({ index: i, score: 1.0 })),
          rerankApplied: false,
          message: '无效的 modelId 格式，使用原始排序',
        };
      }

      const providerKey = modelId.slice(0, sepIndex);
      const modelName = modelId.slice(sepIndex + 1);

      // info 查找 provider 账户配置
      const runConfig = await resolveRuntimeConfigForAccount(providerKey);
      if (!runConfig) {
        aiLogger.warn(
          `[KnowledgeRerankService] 未找到 Provider 账户: "${providerKey}"`,
        );
        return {
          results: documents.map((_, i) => ({ index: i, score: 1.0 })),
          rerankApplied: false,
          message: '未找到 Provider 账户，使用原始排序',
        };
      }

      // info 覆盖 modelId 为 rerank 模型
      const rerankConfig = {
        ...runConfig,
        modelId: modelName,
      };

      // info 创建 rerank 模型
      const rerankModel = createRerankModel(rerankConfig);

      // info 调用 AI SDK rerank 进行精排
      const result = await rerank({
        model: rerankModel as RerankingModelV3,
        query,
        documents: documents.map((d) => d.content),
      });

      // info 转换结果为统一格式：{ index, score }
      return {
        results: result.ranking.map((item) => ({
          index: item.originalIndex,
          score: item.score,
        })),
        rerankApplied: true,
      };
    } catch (error) {
      aiLogger.error(
        `[KnowledgeRerankService] Rerank 精排失败: ${String(error)}`,
      );
      // info 降级：返回原始排序
      return {
        results: documents.map((_, i) => ({ index: i, score: 1.0 })),
        rerankApplied: false,
        message: 'Rerank 模型未配置或调用失败，使用原始排序',
      };
    }
  }
}

export const knowledgeRerankService = new KnowledgeRerankService();