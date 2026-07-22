import { LogicFuncProps } from '../../../router';
import { AIKnowledgeStore } from '../../../store/ai/knowledge';
import { KnowledgeIndexStore } from '../../../../ai/tools/repository/KnowledgeIndexStore';
import { knowledgeIndexStoreCache } from '../../../../ai/tools/repository/KnowledgeIndexStoreCache';

type AIKnowledgeDelProps = LogicFuncProps<void, { id: number }>;

// info 删除知识库（同时清理向量索引文件）
export default async function (requestData: AIKnowledgeDelProps) {
  const {
    requestBody: {
      body: { id },
    },
  } = requestData;

  await AIKnowledgeStore.deleteKnowledge(id);

  // info 清理该知识库的独立向量索引文件
  KnowledgeIndexStore.deleteIndex(String(id));

  // info 失效缓存中的 KnowledgeIndexStore 实例
  await knowledgeIndexStoreCache.invalidate(String(id));
}
