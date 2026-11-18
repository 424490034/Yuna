/**
 * goalStateRpc — IDE 目标模式状态查询与用户停止通道
 *
 * 渲染层在线程激活时通过 POST 获取当前线程 goal 快照；状态变化经 goal_updated 事件推送。
 * stop 动作直接调用线程挂载的 runtime.pauseGoal，触发暂停落库与事件同步。
 */

import type { LogicFuncProps } from '../../router';
import {
  peekGoalModeStateForThread,
  getGoalModeRuntimeForThread,
} from '../../../aiRuntime/ide/goals/goalModeHost';
import type { GoalModeState } from '../../../aiRuntime/ide/goals/goalModeCore';

/** 目标状态 RPC 请求体 */
export type IdeGoalStateRpcReq = {
  /** 动作：get=读取线程目标状态；stop=暂停当前目标 */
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

/** 路由 props 类型 */
type Props = LogicFuncProps<IdeGoalStateRpcReq, IdeGoalStateRpcResp>;

/**
 * 解析线程 id
 * @param body 请求体
 */
function readThreadId(body: Record<string, unknown>): string | null {
  const threadId = typeof body.threadId === 'string' ? body.threadId.trim() : '';
  return threadId || null;
}

/**
 * 执行停止动作（用户状态条停止入口）
 * @param threadId 线程 id
 */
async function stopGoal(threadId: string): Promise<IdeGoalStateRpcResp> {
  const runtime = getGoalModeRuntimeForThread(threadId);
  if (!runtime) {
    return { ok: false, error: 'goal runtime not ready' };
  }
  try {
    await runtime.pauseGoal();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  return { ok: true, state: peekGoalModeStateForThread(threadId) ?? null };
}

/** /ide/goal-state/rpc：读取线程目标状态或停止当前目标 */
export default async function (props: Props): Promise<IdeGoalStateRpcResp> {
  const body = (props?.requestBody?.body ?? {}) as Record<string, unknown>;
  const action = typeof body.action === 'string' ? body.action : '';
  if (action !== 'get' && action !== 'stop') {
    return { ok: false, error: `unknown action: ${action || '(empty)'}` };
  }
  const threadId = readThreadId(body);
  if (!threadId) {
    return { ok: false, error: 'threadId is required' };
  }
  if (action === 'stop') {
    return stopGoal(threadId);
  }
  return { ok: true, state: peekGoalModeStateForThread(threadId) ?? null };
}
