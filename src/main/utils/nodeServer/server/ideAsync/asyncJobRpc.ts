/**
 * asyncJobRpc — IDE 后台任务快照与取消通道。
 *
 * 渲染层通过 POST 调用：`snapshot` 返回主进程任务与 worker 作业的合并快照，
 * `cancel` 按 jobId 中止运行中任务。worker 作业只可查询，取消返回不支持标记。
 */

import type { LogicFuncProps } from '../../router';
import { getIdeAsyncJobManager } from '../../../aiRuntime/ide/chat/ideAsyncJobs';
import { buildIdeAsyncJobSnapshots } from '../../../aiRuntime/ide/chat/asyncJobSnapshotCore';
import type { IdeAsyncJobSnapshot } from '../../../aiRuntime/ide/chat/asyncJobSnapshotCore';
import {
  hasWorkerAsyncJob,
  listWorkerAsyncJobSnapshots,
  mergeAsyncJobSnapshots,
} from '../../../aiRuntime/ide/chat/workerAsyncJobRegistry';

/** worker 作业取消不支持提示 */
const WORKER_CANCEL_UNSUPPORTED = 'worker background jobs do not support cancellation';

/** 后台任务 RPC 请求体 */
export type IdeAsyncJobRpcReq = {
  /** 动作：snapshot=任务快照 / cancel=取消任务 */
  action?: string;
  /** 取消目标任务 id */
  jobId?: string;
};

/** 后台任务 RPC 响应 */
export interface IdeAsyncJobRpcResp {
  /** 是否成功 */
  ok: boolean;
  /** 是否已取消 */
  cancelled?: boolean;
  /** 是否属于当前不支持的操作 */
  unsupported?: boolean;
  /** 操作说明 */
  message?: string;
  /** 任务快照列表 */
  jobs?: IdeAsyncJobSnapshot[];
  /** 失败原因 */
  error?: string;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<IdeAsyncJobRpcReq, IdeAsyncJobRpcResp>;

/**
 * 处理后台任务 RPC 动作（默认路由与单测共用）。
 * @param body 请求体
 */
export async function handleAsyncJobRpc(
  body: IdeAsyncJobRpcReq,
): Promise<IdeAsyncJobRpcResp> {
  const action = typeof body.action === 'string' ? body.action : '';
  const manager = getIdeAsyncJobManager();
  if (action === 'snapshot') {
    // info 客户端状态与投递事件同源：快照同时带出已投递/待投递标记
    const mainJobs = manager
      ? buildIdeAsyncJobSnapshots(
          manager.list().map((job) => ({
            ...job,
            deliveryPending: manager.isDeliveryPending(job.id),
          })),
        )
      : [];
    const workerJobs = listWorkerAsyncJobSnapshots();
    return {
      ok: true,
      jobs: mergeAsyncJobSnapshots(mainJobs, workerJobs),
    };
  }
  if (action === 'cancel') {
    const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
    if (!jobId) {
      return { ok: false, error: 'jobId is required' };
    }
    if (manager?.cancel(jobId)) {
      return { ok: true, cancelled: true };
    }
    if (hasWorkerAsyncJob(jobId)) {
      return {
        ok: true,
        cancelled: false,
        unsupported: true,
        message: WORKER_CANCEL_UNSUPPORTED,
      };
    }
    if (!manager) {
      return { ok: false, error: 'background jobs are unavailable' };
    }
    return { ok: false, error: `job not found or not running: ${jobId}` };
  }
  return { ok: false, error: `unknown action: ${action || '(empty)'}` };
}

/** /ide/async-job/rpc：后台任务快照与取消 */
export default async function (props: Props): Promise<IdeAsyncJobRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as IdeAsyncJobRpcReq;
  return handleAsyncJobRpc(body);
}
