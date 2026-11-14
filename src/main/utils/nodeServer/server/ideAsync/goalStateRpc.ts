/**
 * goalStateRpc — IDE 目标模式状态查询通道。
 *
 * 渲染层切线程时通过 POST 拉取当前线程 goal 快照；后续变化由 goal_updated 事件推送。
 */

import type { LogicFuncProps } from '../../router';
import { peekGoalModeStateForThread } from '../../../aiRuntime/ide/goals/goalModeHost';
import type { GoalModeState } from '../../../aiRuntime/ide/goals/goalModeCore';

/** 目标状态 RPC 请求体 */
export type IdeGoalStateRpcReq = {
  /** 动作：get=读取线程目标状态 */
  action?: string;
  /** 线程标识 */
  threadId?: string;
};

/** 目标状态 RPC 响应 */
export interface IdeGoalStateRpcResp {
  /** 是否成功 */
  ok: boolean;
  /** 当前目标状态（无目标时为 null） */
  state?: GoalModeState | null;
  /** 失败原因 */
  error?: string;
}

/** 路由 props 别名 */
type Props = LogicFuncProps<IdeGoalStateRpcReq, IdeGoalStateRpcResp>;

/** /ide/goal-state/rpc：读取线程目标状态 */
export default async function (props: Props): Promise<IdeGoalStateRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  if (action !== 'get') {
    return { ok: false, error: `unknown action: ${action || '(empty)'}` };
  }
  const threadId = typeof body.threadId === 'string' ? body.threadId.trim() : '';
  if (!threadId) {
    return { ok: false, error: 'threadId is required' };
  }
  return { ok: true, state: peekGoalModeStateForThread(threadId) ?? null };
}
