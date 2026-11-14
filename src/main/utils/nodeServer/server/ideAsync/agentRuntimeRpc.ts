/**
 * agentRuntimeRpc — 代理运行时观测通道（账户池配额 / worker 池统计）
 *
 * 只读查询：渲染层/诊断工具按 action 拉取当前进程内运行时快照。
 */

import type { LogicFuncProps } from '../../router';
import { getAccountPoolsSnapshot } from '../../../aiRuntime/ide/subagents/accountPoolService';
import { getSubagentWorkerPoolStats } from '../../../aiRuntime/ide/subagents/worker/subagentWorkerHost';
import type { AccountPoolRuntimeStats } from '../../../aiRuntime/core/accountPoolCore';
import type { SubagentWorkerPoolStats } from '../../../aiRuntime/ide/subagents/worker/subagentWorkerPoolCore';

/** 请求体 */
export type IdeAgentRuntimeRpcReq = {
  /** 动作：accountPools=账户池配额快照；worker=worker 池统计 */
  action?: string;
};

/** 响应体 */
export interface IdeAgentRuntimeRpcResp {
  /** 是否成功 */
  ok: boolean;
  /** 账户池快照（action=accountPools） */
  accountPools?: {
    /** 各池统计 */
    pools: AccountPoolRuntimeStats[];
    /** 在途池租约数 */
    leases: number;
  };
  /** worker 池统计（action=worker） */
  worker?: SubagentWorkerPoolStats;
  /** 失败原因 */
  error?: string;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<IdeAgentRuntimeRpcReq, IdeAgentRuntimeRpcResp>;

/** /ide/agent-runtime/rpc：运行时只读快照 */
export default async function (props: Props): Promise<IdeAgentRuntimeRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  if (action === 'accountPools') {
    return { ok: true, accountPools: getAccountPoolsSnapshot() };
  }
  if (action === 'worker') {
    return { ok: true, worker: getSubagentWorkerPoolStats() };
  }
  return { ok: false, error: `unknown action: ${action || '(empty)'}` };
}
