import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeModel } from '../../../types/ai/knowledgeType';
import type { KnowledgeSearchMode, KnowledgeStatus, ChunkStrategy } from '../../../types/ai/knowledgeType';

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

  return result;
}
