/** goalState.ts — 目标模式状态查询 API hook（nodeServer POST 通道）。 */

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import type { GoalStateRpcResponse } from '../types/goalTypes';

/** 目标状态 RPC 请求体 */
export interface GoalStateRpcBody {
  /** 动作 */
  action: 'get';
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
