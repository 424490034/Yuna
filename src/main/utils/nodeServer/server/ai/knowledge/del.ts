import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';

type AIKnowledgeDelProps = LogicFuncProps<void, { id: number }>;

// info 删除知识库
export default async function (requestData: AIKnowledgeDelProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  await AIKnowledgeStore.deleteKnowledge(id);
}
