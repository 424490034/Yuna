import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { AIKnowledgeChunk } from '../../../types/ai/knowledgeType';

type AIKnowledgeChunkListProps = LogicFuncProps<
  AIKnowledgeChunk[],
  { itemId: string }
>;

// info 获取知识块列表
export default async function (requestData: AIKnowledgeChunkListProps) {
  const {
    requestBody: {
      body: { itemId },
    },
  } = requestData;

  const chunks = await AIKnowledgeStore.getChunksByItemId(itemId);

  return chunks;
}