import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeItem } from '../../../types/ai/knowledgeType';
import { KnexQueryReturn } from '../../../../sqlite3/knex';
import {
  compareKnowledgeCursorKeys,
  encodeKnowledgeCursor,
  paginateKnowledgeByCursor,
} from '../../../../ai/tools/repository/knowledgeCursorPage';

// info 列表响应：保留 page 兼容字段，并附加稳定游标
type AIKnowledgeItemListResponse = KnexQueryReturn<AIKnowledgeItem> & {
  nextCursor: string | null;
};

type AIKnowledgeItemListProps = LogicFuncProps<
  AIKnowledgeItemListResponse,
  { baseId: number; page?: number; pageSize?: number; cursor?: string }
>;

// info 知识项排序键：创建时间升序，id 作为确定性 tie-breaker
function itemKeyOf(item: AIKnowledgeItem) {
  return { primary: item.createdAt ?? 0, id: item.id };
}

// info 获取知识项分页列表
export default async function (requestData: AIKnowledgeItemListProps) {
  const {
    requestBody: {
      body: { baseId, page = 1, pageSize = 20, cursor },
    },
  } = requestData;

  const items = await AIKnowledgeStore.getItemsByBaseId(baseId);
  const total = items.length;

  // info 游标模式：键集定位，避免 offset 深翻页与翻页期间重复/漏项
  if (cursor && cursor.trim().length > 0) {
    const pageResult = paginateKnowledgeByCursor(items, {
      limit: pageSize,
      cursor,
      keyOf: itemKeyOf,
    });
    return {
      list: pageResult.items,
      total,
      page: 1,
      pageSize,
      nextCursor: pageResult.nextCursor,
    };
  }

  // info 页码模式：先按确定性顺序排序再切片，保证相同数据多次请求顺序一致
  const sorted = [...items].sort((a, b) =>
    compareKnowledgeCursorKeys(itemKeyOf(a), itemKeyOf(b)),
  );
  const start = (page - 1) * pageSize;
  const list = sorted.slice(start, start + pageSize);
  const last = list[list.length - 1];
  const hasMore = start + list.length < sorted.length;
  const nextCursor = hasMore && last ? encodeKnowledgeCursor(itemKeyOf(last)) : null;

  return {
    list,
    total,
    page,
    pageSize,
    nextCursor,
  };
}