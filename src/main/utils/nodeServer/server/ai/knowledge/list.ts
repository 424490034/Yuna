import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeModel } from '../../../types/ai/knowledgeType';

type AIKnowledgeListProps = LogicFuncProps<
  {
    list: AIKnowledgeModel[];
    total: number;
  },
  { page?: number; pageSize?: number; name?: string }
>;

// info 获取知识库列表
export default async function (requestData: AIKnowledgeListProps) {
  const {
    requestBody: {
      body: { page, pageSize, name },
    },
  } = requestData;

  const result = await AIKnowledgeStore.getKnowledgeList(page, pageSize, name);

  return result;
}
