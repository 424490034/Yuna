/** goalState.ts — 目标模式状态查询 API hook（nodeServer POST 通道）。 */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type { GoalStateRpcResponse } from '../types/goalTypes';

/** 目标状态 RPC 请求体 */
export interface GoalStateRpcBody {
  /** 动作：get=读取；stop=暂停当前目标 */
  action: 'get' | 'stop';
  /** 线程标识 */
  threadId: string;
}

/** 读取线程目标状态 */
export const useGoalStateSnapshot = () =>
  useRequest<GoalStateRpcResponse, GoalStateRpcBody>(
    {
      url: NodeIPCServerUrl.IdeGoalStateRpc,
      method: 'post',
    },
    { manual: true },
  );

/** 暂停当前线程目标（用户停止入口） */
export const useGoalStateStop = () =>
  useRequest<GoalStateRpcResponse, GoalStateRpcBody>(
    {
      url: NodeIPCServerUrl.IdeGoalStateRpc,
      method: 'post',
    },
    { manual: true },
  );
