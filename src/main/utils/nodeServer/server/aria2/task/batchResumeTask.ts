import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 批量恢复任务请求参数
 */
export interface BatchResumeTaskRequest {
  gids: string[]; // 任务ID数组
}

/**
 * 批量操作结果
 */
export interface BatchOperationResult {
  results: Array<{
    gid: string;
    success: boolean;
    result?: string;
    error?: string;
  }>;
  totalCount: number;
  successCount: number;
  failedCount: number;
}

type BatchResumeTaskProps = LogicFuncProps<BatchResumeTaskRequest, BatchOperationResult>;

/**
 * 批量恢复任务
 */
export default async function batchResumeTask({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: BatchResumeTaskProps): Promise<BatchOperationResult> {
  const { gids } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 批量恢复任务:', { gids });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 批量恢复任务
  const results = [];
  for (const gid of gids) {
    try {
      // 恢复任务
      const result = await Aria2Application.engineClient.resumeTask({ gid });
      results.push({ gid, success: true, result });
    } catch (error) {
      results.push({ gid, success: false, error: (error as Error).message });
    }
  }
  
  const batchResult = {
    results,
    totalCount: gids.length,
    successCount: results.filter(r => r.success).length,
    failedCount: results.filter(r => !r.success).length
  };
  
  aria2Logger.info('[Aria2-Server] 批量恢复任务完成');
  
  return batchResult;
}