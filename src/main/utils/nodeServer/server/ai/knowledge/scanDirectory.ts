// info 目录扫描 API handler
// info 入队目录扫描任务，异步枚举 rootPath 并批量导入受支持文件
import { LogicFuncProps } from '../../../router';
import { jobManager } from '../../../../ai/tools/repository/JobManager';
import { createError } from '../../../../ai/errors/errors';

// info 目录扫描请求参数
type AIKnowledgeScanDirectoryRequest = {
  baseId: number;
};

type AIKnowledgeScanDirectoryProps = LogicFuncProps<
  { jobId: string },
  AIKnowledgeScanDirectoryRequest
>;

// info 触发知识库目录扫描：入队 scan 任务并返回 jobId 供前端轮询进度
export default async function (requestData: AIKnowledgeScanDirectoryProps) {
  const {
    requestBody: {
      body: { baseId },
    },
  } = requestData;

  // info 参数校验：baseId 必填数字
  if (typeof baseId !== 'number' || !Number.isFinite(baseId)) {
    throw createError('INVALID_INPUT', '参数缺失: baseId', { statusCode: 400 });
  }

  const job = await jobManager.enqueueJob(
    'scan',
    baseId,
    undefined,
    // info 首扫与手动扫描共用一个活跃任务幂等键，排队/运行期间重复入队直接复用原任务
    `scan-${baseId}`,
  );

  return { jobId: job.id };
}
