/** asyncJobs.ts — 后台任务快照/取消 API hooks（nodeServer POST 通道）。 */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { AsyncJobRpcResponse } from '../types/asyncJobTypes';

/** 后台任务 RPC 请求体 */
export interface AsyncJobRpcBody {
  /** 动作：snapshot/cancel */
  action: 'snapshot' | 'cancel';
  /** 取消目标任务 id */
  jobId?: string;
}

/** 拉取后台任务快照 */
export const useAsyncJobSnapshot = () =>
  useRequest<AsyncJobRpcResponse, AsyncJobRpcBody>(
    {
      url: NodeIPCServerUrl.IdeAsyncJobRpc,
      method: 'post',
    },
    { manual: true },
  );

/** 取消后台任务 */
export const useCancelAsyncJob = () =>
  useRequest<AsyncJobRpcResponse, AsyncJobRpcBody>(
    {
      url: NodeIPCServerUrl.IdeAsyncJobRpc,
      method: 'post',
    },
    { manual: true },
  );
