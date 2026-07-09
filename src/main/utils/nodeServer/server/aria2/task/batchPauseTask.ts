import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';

/**
 * 批量暂停任务请求参数
 */
export interface BatchPauseTaskRequest {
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

type BatchPauseTaskProps = LogicFuncProps<BatchPauseTaskRequest, BatchOperationResult>;

/**
 * 批量暂停任务
 */
export default async function batchPauseTask({
  source: _source,
  requestBody,
  responseBody: _responseBody,
}: BatchPauseTaskProps): Promise<BatchOperationResult> {
  const { gids } = requestBody.body;
  aria2Logger.info('[Aria2-Server] 批量暂停任务:', { gids });
  
  if (!Aria2Application.engineClient) {
    throw new Error('Aria2引擎客户端未初始化');
  }
  
  // 批量暂停任务
  const results = [];
  for (const gid of gids) {
    try {
      // 暂停任务
      const result = await Aria2Application.engineClient.pauseTask({ gid });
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
  
  aria2Logger.info('[Aria2-Server] 批量暂停任务完成');
  
  return batchResult;
}
