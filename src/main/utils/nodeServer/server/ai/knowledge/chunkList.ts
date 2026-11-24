import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeChunk } from '../../../types/ai/knowledgeType';
import { createError } from '../../../../ai/errors/errors';
import {
  compareKnowledgeCursorKeys,
  encodeKnowledgeCursor,
  paginateKnowledgeByCursor,
} from '../../../../ai/tools/repository/knowledgeCursorPage';

type AIKnowledgeChunkListResponse = {
  chunks: AIKnowledgeChunk[];
  total: number;
  page: number;
  pageSize: number;
  // info 稳定游标：客户端带上后走键集分页
  nextCursor: string | null;
};

type AIKnowledgeChunkListProps = LogicFuncProps<
  AIKnowledgeChunkListResponse,
  { itemId: string; page?: number; pageSize?: number; cursor?: string }
>;

// info 知识块排序键：块序号升序，id 作为确定性 tie-breaker
function chunkKeyOf(chunk: AIKnowledgeChunk) {
  return { primary: chunk.chunkIndex ?? 0, id: chunk.id };
}

// info 获取知识块列表（后端分页）
export default async function (requestData: AIKnowledgeChunkListProps) {
  const {
    requestBody: {
      body: { itemId, page = 1, pageSize = 10, cursor },
    },
  } = requestData;

  // info 参数校验：itemId 必填，缺失时返回结构化错误（400），避免 knex 编译错误退化为 500
  if (!itemId || typeof itemId !== 'string') {
    throw createError('INVALID_INPUT', '参数缺失: itemId', { statusCode: 400 });
  }

  // info 游标模式：整体取回后键集定位，避免 offset 深翻页与写入期间重复/漏项
  if (cursor && cursor.trim().length > 0) {
    const chunks = await AIKnowledgeStore.getChunksByItemId(itemId);
    const pageResult = paginateKnowledgeByCursor(chunks, {
      limit: pageSize,
      cursor,
      keyOf: chunkKeyOf,
    });
    return {
      chunks: pageResult.items,
      total: chunks.length,
      page: 1,
      pageSize,
      nextCursor: pageResult.nextCursor,
    };
  }

  const result = await AIKnowledgeStore.getChunksByItemIdPaginated(itemId, page, pageSize);
  const sorted = [...result.list].sort((a, b) =>
    compareKnowledgeCursorKeys(chunkKeyOf(a), chunkKeyOf(b)),
  );
  const start = (page - 1) * pageSize;
  const last = sorted[sorted.length - 1];
  const hasMore = start + sorted.length < result.total;
  const nextCursor = hasMore && last ? encodeKnowledgeCursor(chunkKeyOf(last)) : null;

  return {
    chunks: sorted,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    nextCursor,
  };
}