import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeModel } from '../../../types/ai/knowledgeType';

export type AIKnowledgeEditRequest = Partial<AIKnowledgeModel> & {
  id: number;
};

type AIKnowledgeEditProps = LogicFuncProps<void, AIKnowledgeEditRequest>;

// info 更新知识库
export default async function (requestData: AIKnowledgeEditProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { id, ...data } = body;

  await AIKnowledgeStore.updateKnowledge(id, data);
}
