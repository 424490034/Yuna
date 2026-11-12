/**
 * asyncJobRpc — IDE 后台任务快照与取消通道。
 *
 * 渲染层通过 POST 调用：`snapshot` 返回当前管理器内全部任务快照，
 * `cancel` 按 jobId 中止运行中任务。任务数据全部来自真实后台任务管理器。
 */

import type { LogicFuncProps } from '../../router';
import { getIdeAsyncJobManager } from '../../../aiRuntime/ide/chat/ideAsyncJobs';
import { buildIdeAsyncJobSnapshots } from '../../../aiRuntime/ide/chat/asyncJobSnapshotCore';
import type { IdeAsyncJobSnapshot } from '../../../aiRuntime/ide/chat/asyncJobSnapshotCore';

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
  /** 任务快照列表 */
  jobs?: IdeAsyncJobSnapshot[];
  /** 失败原因 */
  error?: string;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<IdeAsyncJobRpcReq, IdeAsyncJobRpcResp>;

/** /ide/async-job/rpc：后台任务快照与取消 */
export default async function (props: Props): Promise<IdeAsyncJobRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  const manager = getIdeAsyncJobManager();
  if (action === 'snapshot') {
    return {
      ok: true,
      jobs: manager ? buildIdeAsyncJobSnapshots(manager.list()) : [],
    };
  }
  if (action === 'cancel') {
    const jobId = typeof body.jobId === 'string' ? body.jobId.trim() : '';
    if (!jobId) {
      return { ok: false, error: 'jobId is required' };
    }
    if (!manager) {
      return { ok: false, error: 'background jobs are unavailable' };
    }
    const cancelled = manager.cancel(jobId);
    return { ok: cancelled, cancelled };
  }
  return { ok: false, error: `unknown action: ${action || '(empty)'}` };
}
