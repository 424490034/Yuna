import { LogicFuncProps } from '../../../router';
import { jobManager } from '../../../../ai/tools/repository/JobManager';

type AIKnowledgeReindexProps = LogicFuncProps<void, { baseId: number }>;

// info 重新索引知识库：文件扫描 → 文本分块 → 嵌入向量化 → 存储分块
// info 通过 JobManager 异步执行，不阻塞 HTTP 响应
// info 返回 jobId 用于前端轮询进度
export default async function (requestData: AIKnowledgeReindexProps) {
  const {
    requestBody: {
      body: { baseId },
    },
  } = requestData;

  // info 入队全量重新索引任务，异步执行
  const job = await jobManager.enqueueJob('reindex', baseId, undefined, `reindex-${baseId}`);

  return { jobId: job.id };
}