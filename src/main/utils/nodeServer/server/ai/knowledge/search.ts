// info 知识库搜索 API handler
import { LogicFuncProps } from '../../../router';
import { KnowledgeSearchService } from '../../../../ai/tools/repository/KnowledgeSearchService';
import type { KnowledgeSearchOutputItem } from '../../../../ai/tools/repository/KnowledgeSearchService';

// info 知识库搜索请求参数
export type AIKnowledgeSearchRequest = {
  query: string;
  knowledgeBaseId: number;
  queryVector?: number[];
  topK?: number;
};

type AIKnowledgeSearchProps = LogicFuncProps<
  KnowledgeSearchOutputItem[],
  AIKnowledgeSearchRequest
>;

// info 搜索知识库
export default async function (requestData: AIKnowledgeSearchProps) {
  const {
    requestBody: {
      body: { query, knowledgeBaseId, queryVector, topK },
    },
  } = requestData;

  const results = await KnowledgeSearchService.search({
    query,
    knowledgeBaseId,
    queryVector,
    topK,
  });

  return results;
}