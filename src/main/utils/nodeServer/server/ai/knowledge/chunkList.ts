import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeChunk } from '../../../types/ai/knowledgeType';

type AIKnowledgeChunkListResponse = {
  chunks: AIKnowledgeChunk[];
  total: number;
  page: number;
  pageSize: number;
};

type AIKnowledgeChunkListProps = LogicFuncProps<
  AIKnowledgeChunkListResponse,
  { itemId: string; page?: number; pageSize?: number }
>;

// info 获取知识块列表（后端分页）
export default async function (requestData: AIKnowledgeChunkListProps) {
  const {
    requestBody: {
      body: { itemId, page = 1, pageSize = 10 },
    },
  } = requestData;

  const result = await AIKnowledgeStore.getChunksByItemIdPaginated(itemId, page, pageSize);

  return {
    chunks: result.list,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
  };
}