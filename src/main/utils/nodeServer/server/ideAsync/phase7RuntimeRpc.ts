/**
 * phase7RuntimeRpc — 七期运行时统一 RPC 入口，按 { domain, action, payload } 分发。
 */

import { NodeIPCServerUrl } from '../../consts/router';
import type { LogicFuncProps } from '../../router';
import { dispatchPhase7RuntimeWithGate } from './phase7Runtime/gatedDispatch';
import { isRecord } from './phase7Runtime/support';
import type {
  Phase7RuntimeRequest,
  Phase7RuntimeResponse,
} from './phase7Runtime/types';

/** 七期运行时 RPC 请求 */
export type IdePhase7RuntimeRpcReq = Phase7RuntimeRequest;

/** 七期运行时 RPC 响应 */
export type IdePhase7RuntimeRpcResp = Phase7RuntimeResponse;

/** 逻辑函数入参 */
type Props = LogicFuncProps<IdePhase7RuntimeRpcReq, IdePhase7RuntimeRpcResp>;

/** /ide/phase7-runtime/rpc：七期运行时统一调度 */
export default async function phase7RuntimeRpc(props: Props): Promise<IdePhase7RuntimeRpcResp> {
  /** 请求体 */
  const body = props?.requestBody?.body;
  if (!isRecord(body)) {
    return { ok: false, code: 'invalid-request', error: 'request body must be an object' };
  }
  return dispatchPhase7RuntimeWithGate({
    domain: body.domain,
    action: body.action,
    payload: body.payload,
  });
}

/** 路由注册表（由 IDE 异步路由统一展开） */
export const phase7RuntimeRoute = {
  [NodeIPCServerUrl.IdePhase7RuntimeRpc]: phase7RuntimeRpc,
};
