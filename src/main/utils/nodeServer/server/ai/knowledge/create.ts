import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeModel } from '../../../types/ai/knowledgeType';
import type { KnowledgeSearchMode, KnowledgeStatus, ChunkStrategy } from '../../../types/ai/knowledgeType';
import { jobManager } from '../../../../ai/tools/repository/JobManager';
import { aiLogger } from '../../../../logger';

// info 创建知识库请求参数（RAG 字段可选，由存储层填充默认值）
export type AIKnowledgeCreateRequest = {
  name: string;
  description?: string;
  rootPath: string;
  chunkSize?: number;
  chunkOverlap?: number;
  chunkStrategy?: ChunkStrategy;
  chunkSeparator?: string;
  embeddingModelId?: string;
  dimensions?: number;
  rerankModelId?: string;
  threshold?: number;
  documentCount?: number;
  searchMode?: KnowledgeSearchMode;
  hybridAlpha?: number;
  status?: KnowledgeStatus;
  error?: string;
  groupId?: string;
};

type AIKnowledgeCreateProps = LogicFuncProps<
  AIKnowledgeModel,
  AIKnowledgeCreateRequest
>;

// info 创建知识库
export default async function (requestData: AIKnowledgeCreateProps) {
  const {
    requestBody: { body },
  } = requestData;

  const result = await AIKnowledgeStore.createKnowledge(body);

  // info 建库成功后自动触发一次目录首扫（异步，默认开启；先统计文件数再推进度）
  try {
    // info 与手动扫描复用同一个活跃任务幂等键，首扫未完成时再次点击扫描不会重复入队
    await jobManager.enqueueJob(
      'scan',
      result.id,
      undefined,
      `scan-${result.id}`,
    );
  } catch (scanErr) {
    // info 首扫入队失败不影响建库结果
    aiLogger.error(
      `[AIKnowledgeCreate] 首扫任务入队失败: baseId=${result.id}, error=${String(scanErr)}`,
    );
  }

  return result;
}
