import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeChunk } from '../../../types/ai/knowledgeType';
import { createError } from '../../../../ai/errors/errors';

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

  // info 参数校验：itemId 必填，缺失时返回结构化错误（400），避免 knex 编译错误退化为 500
  if (!itemId || typeof itemId !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: itemId', { statusCode: 400 });
  }

  const result = await AIKnowledgeStore.getChunksByItemIdPaginated(itemId, page, pageSize);

  return {
    chunks: result.list,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
  };
}