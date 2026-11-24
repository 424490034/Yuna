import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeItem } from '../../../types/ai/knowledgeType';
import { KnexQueryReturn } from '../../../../sqlite3/knex';
import { paginateKnowledgeByCursor } from '../../../../ai/tools/repository/knowledgeCursorPage';

// info 搜索响应：保留 page 兼容字段，游标模式附加 nextCursor
type AIKnowledgeItemSearchResponse = KnexQueryReturn<AIKnowledgeItem> & {
  nextCursor?: string | null;
};

type AIKnowledgeItemSearchProps = LogicFuncProps<
  AIKnowledgeItemSearchResponse,
  { baseId: number; keyword?: string; page?: number; pageSize?: number; cursor?: string }
>;

// info 搜索排序键：名称升序，id 作为确定性 tie-breaker
function itemKeyOf(item: AIKnowledgeItem) {
  return { primary: item.name ?? '', id: item.id };
}

// info 按关键词分页搜索知识项（IDE composer 文档选择器使用）
export default async function (requestData: AIKnowledgeItemSearchProps) {
  const {
    requestBody: {
      body: { baseId, keyword, page = 1, pageSize = 20, cursor },
    },
  } = requestData;

  // info 页码模式保持原有 store 透传，兼容既有调用方
  if (!cursor || cursor.trim().length === 0) {
    return await AIKnowledgeStore.searchItemsByBaseId(baseId, keyword, page, pageSize);
  }

  // info 游标模式：整体取回命中集后按名称 + id 键集定位，避免同名项跨页漂移
  const result = await AIKnowledgeStore.searchItemsByBaseId(baseId, keyword, 1, 10000);
  const pageResult = paginateKnowledgeByCursor(result.list, {
    limit: pageSize,
    cursor,
    keyOf: itemKeyOf,
  });
  return {
    list: pageResult.items,
    total: result.total,
    page: 1,
    pageSize,
    nextCursor: pageResult.nextCursor,
  };
}
