import { LogicFuncProps } from '../../../router';
import { reindexBase } from '../../../../ai/tools/repository/ReindexService';

type AIKnowledgeReindexProps = LogicFuncProps<void, { baseId: number }>;

// info 重新索引知识库：文件扫描 → 文本分块 → 嵌入向量化 → 存储分块
export default async function (requestData: AIKnowledgeReindexProps) {
  const {
    requestBody: {
      body: { baseId },
    },
  } = requestData;

  // info 异步执行重新索引，不阻塞 HTTP 响应
  reindexBase(baseId).catch((err) => {
    // info 索引失败已记录在 ReindexService 中
    void err;
  });
}