/** 会话包 RPC（nodeServer POST 通道）：打包导出 / 解包导入 / 外部会话列表与导入 */

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type {
  SessionPackRpcBody,
  SessionPackRpcResult,
} from '../types/sessionPackRpcTypes';

/** 会话包 RPC hook（手动触发，避免打开设置页即请求） */
export const useSessionPackRpc = () =>
  useRequest<SessionPackRpcResult, SessionPackRpcBody>(
    {
      url: NodeIPCServerUrl.IdeSessionPackRpc,
      method: 'post',
    },
    { manual: true },
  );

export type { SessionPackRpcBody, SessionPackRpcResult } from '../types/sessionPackRpcTypes';
