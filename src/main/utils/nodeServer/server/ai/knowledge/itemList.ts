import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeItem } from '../../../types/ai/knowledgeType';
import { KnexQueryReturn } from '../../../../sqlite3/knex';

type AIKnowledgeItemListProps = LogicFuncProps<
  KnexQueryReturn<AIKnowledgeItem>,
  { baseId: number; page?: number; pageSize?: number }
>;

// info 获取知识项分页列表
export default async function (requestData: AIKnowledgeItemListProps) {
  const {
    requestBody: {
      body: { baseId, page = 1, pageSize = 20 },
    },
  } = requestData;

  const items = await AIKnowledgeStore.getItemsByBaseId(baseId);

  const total = items.length;
  const start = (page - 1) * pageSize;
  const list = items.slice(start, start + pageSize);

  return {
    list,
    total,
    page,
    pageSize,
  };
}