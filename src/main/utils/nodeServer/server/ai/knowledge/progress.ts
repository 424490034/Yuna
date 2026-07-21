// info 获取知识库任务进度
// info 支持按 jobId 查询单个任务进度，按 baseId 查询知识库下所有任务进度，或查询全部活跃任务进度
import { LogicFuncProps } from '../../../router';
import { jobManager } from '../../../../ai/tools/repository/JobManager';

type AIKnowledgeProgressProps = LogicFuncProps<
  void,
  { baseId?: number; jobId?: string }
>;

// info 获取任务进度
export default async function (requestData: AIKnowledgeProgressProps) {
  const {
    requestBody: {
      body: { baseId, jobId },
    },
  } = requestData;

  if (jobId) {
    // info 查询单个任务进度
    const progress = jobManager.getJobStatus(jobId);
    return { code: 200, data: progress };
  }

  if (baseId !== undefined) {
    // info 查询指定知识库的任务进度
    const progress = jobManager.getBaseProgress(baseId);
    return { code: 200, data: progress };
  }

  // info 查询所有活跃任务进度
  const progress = jobManager.getActiveProgress();
  return { code: 200, data: progress };
}