import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeItem } from '../../../types/ai/knowledgeType';
import { KnexQueryReturn } from '../../../../sqlite3/knex';

type AIKnowledgeItemSearchProps = LogicFuncProps<
  KnexQueryReturn<AIKnowledgeItem>,
  { baseId: number; keyword?: string; page?: number; pageSize?: number }
>;

// info 按关键词分页搜索知识项（IDE composer 文档选择器使用）
export default async function (requestData: AIKnowledgeItemSearchProps) {
  const {
    requestBody: {
      body: { baseId, keyword, page = 1, pageSize = 20 },
    },
  } = requestData;

  return await AIKnowledgeStore.searchItemsByBaseId(baseId, keyword, page, pageSize);
}
