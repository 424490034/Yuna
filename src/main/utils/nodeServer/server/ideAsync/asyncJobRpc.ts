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
import type { IdeEvictedJob } from '../../../aiRuntime/ide/chat/asyncJobManagerCore';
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
  /** 归属 owner（可选；提供后仅能读取/操作该 owner 的任务） */
  ownerId?: string;
  /** 归属线程（可选；ownerId 缺省时作为归属键） */
  threadId?: string;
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
  /** 已驱逐任务墓碑（按 id 查询结果去向时返回） */
  evicted?: IdeEvictedJob;
  /** 失败原因 */
  error?: string;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<IdeAsyncJobRpcReq, IdeAsyncJobRpcResp>;

/**
 * 解析请求归属键：优先 ownerId，缺省回退 threadId（owner 默认等于线程 id）。
 * @param body 请求体
 * @returns 归属键；未提供时返回 undefined
 */
function resolveOwnerScope(body: IdeAsyncJobRpcReq): string | undefined {
  const owner = typeof body.ownerId === 'string' ? body.ownerId.trim() : '';
  if (owner) {
    return owner;
  }
  const thread = typeof body.threadId === 'string' ? body.threadId.trim() : '';
  return thread || undefined;
}

/**
 * 生成墓碑提示文案（结果去向 + 回收原因）。
 * @param record 墓碑
 */
function formatEvictedMessage(record: IdeEvictedJob): string {
  const result = record.delivered
    ? 'its result was delivered'
    : record.reason === 'cleared'
      ? 'its undelivered result was cleared'
      : 'its result was never delivered';
  const gone =
    record.reason === 'cleared'
      ? 'its row was cleared'
      : 'its row has since expired';
  return `job ${record.id} [${record.type}] ${record.status}; ${result}; ${gone}`;
}

/**
 * 处理后台任务 RPC 动作（默认路由与单测共用）。
 * @param body 请求体
 */
export async function handleAsyncJobRpc(
  body: IdeAsyncJobRpcReq,
): Promise<IdeAsyncJobRpcResp> {
  const action = typeof body.action === 'string' ? body.action : '';
  const manager = getIdeAsyncJobManager();
  const ownerScope = resolveOwnerScope(body);
  if (action === 'snapshot') {
    // info 客户端状态与投递事件同源：快照同时带出已投递/待投递标记
    const mainJobs = manager
      ? buildIdeAsyncJobSnapshots(
          manager
            .list()
            .filter((job) => !ownerScope || job.ownerId === ownerScope)
            .map((job) => ({
              ...job,
              deliveryPending: manager.isDeliveryPending(job.id),
            })),
        )
      : [];
    // info 指定归属时不再合并无归属的 worker 作业，避免跨 owner 泄露
    const workerJobs = ownerScope ? [] : listWorkerAsyncJobSnapshots();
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
    // info 已驱逐任务返回墓碑（结果去向），而非仅报未找到
    const evicted = manager?.getEvictedJob(
      jobId,
      ownerScope ? { ownerId: ownerScope } : undefined,
    );
    if (evicted) {
      return {
        ok: true,
        cancelled: false,
        evicted,
        message: formatEvictedMessage(evicted),
      };
    }
    if (manager) {
      // info 指定归属时先核对任务 owner，跨 owner 不得取消
      const scopedJob = ownerScope ? manager.get(jobId) : undefined;
      const canCancel =
        ownerScope === undefined
          ? manager.cancel(jobId)
          : scopedJob?.ownerId === ownerScope && manager.cancel(jobId);
      if (canCancel) {
        return { ok: true, cancelled: true };
      }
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
