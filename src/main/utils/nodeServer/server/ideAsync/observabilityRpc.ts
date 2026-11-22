/**
 * 可观测性 RPC 入口 — 审批记录回放与用量账本范围统计的统一 nodeServer POST 路由。
 */

import { readIdeUsageJournalRange } from '../../../aiRuntime/ide/chat/usageStatsService';
import { loadToolApprovalReplay } from '../../../aiRuntime/ide/session/toolApprovalRecordsStore';
import { NodeIPCServerUrl } from '../../consts/router';
import type { LogicFuncProps } from '../../router';
import { sessionStoreContext } from './chatRpc';
import {
  dispatchObservabilityRpc,
  type ObservabilityRpcDeps,
  type ObservabilityRpcRequest,
  type ObservabilityRpcResponse,
} from './observabilityRpcCore';

/** 可观测性 RPC 请求 */
export type IdeObservabilityRpcReq = ObservabilityRpcRequest;

/** 可观测性 RPC 响应 */
export type IdeObservabilityRpcResp = ObservabilityRpcResponse;

/** 逻辑函数入参 */
type Props = LogicFuncProps<IdeObservabilityRpcReq, IdeObservabilityRpcResp>;

/** 生产依赖：会话存储上下文、审批回放与范围账本 */
const observabilityDeps: ObservabilityRpcDeps = {
  resolveSession: (threadId) => {
    const context = sessionStoreContext(threadId);
    return context ? { ...context, threadId } : null;
  },
  loadApprovalReplay: (context) =>
    loadToolApprovalReplay({
      root: context.root,
      meta: context.meta,
      threadId: context.threadId,
    }),
  readUsageJournalRange: (fromMs, toMs) => readIdeUsageJournalRange(fromMs, toMs),
};

/** 判断普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** /ide/observability/rpc：可观测性统一调度 */
export default async function observabilityRpc(props: Props): Promise<IdeObservabilityRpcResp> {
  /** 请求体 */
  const body = props?.requestBody?.body;
  if (!isRecord(body)) {
    return { ok: false, code: 'invalid-request', error: 'request body must be an object' };
  }
  return dispatchObservabilityRpc({ action: body.action, payload: body.payload }, observabilityDeps);
}

/** 路由注册表（由 IDE 异步路由统一展开） */
export const observabilityRoute = {
  [NodeIPCServerUrl.IdeObservabilityRpc]: observabilityRpc,
};
