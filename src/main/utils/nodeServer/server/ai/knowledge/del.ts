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

  // info 先关闭缓存中的索引连接，再删除文件，避免 Windows 下数据库句柄占用导致目录删除失败
  await knowledgeIndexStoreCache.invalidate(String(id));

  // info 清理该知识库的独立向量索引文件
  KnowledgeIndexStore.deleteIndex(String(id));
}
