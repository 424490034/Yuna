import { LogicFuncProps } from '../../../router';
import { aria2Logger } from '../../../../logger';
import type { StopSeedingResponse } from './stopSeeding';
import { stopSeedingCore } from './stopSeeding';

/**
 * 批量停止做种请求
 */
export interface BatchStopSeedingRequest {
  /** 任务 GID 列表 */
  gids: string[];
}

/** 单个任务停止做种结果 */
export interface BatchStopSeedingItemResult {
  /** 任务 GID */
  gid: string;
  /** 是否成功 */
  success: boolean;
  /** 是否已停止 */
  stopped?: boolean;
  /** 失败原因 */
  error?: string;
}

/**
 * 批量停止做种响应
 */
export interface BatchStopSeedingResponse {
  /** 逐项结果 */
  results: BatchStopSeedingItemResult[];
  /** 总数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
}

type BatchStopSeedingProps = LogicFuncProps<
  BatchStopSeedingRequest,
  BatchStopSeedingResponse
>;

/**
 * 批量停止做种
 * 逐项强制暂停活动中的做种任务，单项失败不影响其他任务
 */
export default async function batchStopSeeding({
  requestBody,
}: BatchStopSeedingProps): Promise<BatchStopSeedingResponse> {
  const { gids } = requestBody.body;
  if (!gids || gids.length === 0) {
    throw new Error('任务 GID 列表不能为空');
  }

  aria2Logger.info('[Aria2-Server] 批量停止做种:', { count: gids.length });

  const results: BatchStopSeedingItemResult[] = [];
  for (const gid of gids) {
    try {
      const result: StopSeedingResponse = await stopSeedingCore({ gid });
      results.push({
        gid,
        success: true,
        stopped: result.stopped,
      });
    } catch (err) {
      results.push({
        gid,
        success: false,
        error: (err as Error).message,
      });
    }
  }

  const successCount = results.filter((item) => item.success).length;
  return {
    results,
    totalCount: results.length,
    successCount,
    failedCount: results.length - successCount,
  };
}
