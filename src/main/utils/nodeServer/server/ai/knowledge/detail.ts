import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeModel } from '../../../types/ai/knowledgeType';

type AIKnowledgeDetailProps = LogicFuncProps<
  AIKnowledgeModel | undefined,
  { id: number }
>;

// info 获取知识库详情
export default async function (requestData: AIKnowledgeDetailProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  const result = await AIKnowledgeStore.getKnowledgeDetail(id);

  return result;
}
