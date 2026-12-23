// info Yuna Browser Relay 接口封装（nodeServer POST）：状态/启动/安装/打开扩展页

import type {
  BrowserRelayRpcRequest,
  BrowserRelayRpcResponse,
} from '../vendor/shared/ide/browserRelay';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';

/** Browser Relay RPC（手动触发；action 由调用方传入） */
export const useBrowserRelayRpc = () =>
  useRequest<BrowserRelayRpcResponse, BrowserRelayRpcRequest>(
    {
      url: NodeIPCServerUrl.IdeBrowserRelayRpc,
      method: 'post',
    },
    { manual: true },
  );
