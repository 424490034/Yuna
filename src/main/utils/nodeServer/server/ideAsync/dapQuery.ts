// info IDE 调试查询路由（只读四路由：会话列表/栈/作用域/变量；适配器清单独占 dapAdapterQuery）
// info 仅调用 dapSessionManager 既有公开方法，不直连内部会话表；
// info 会话不存在统一返回 dap-session-not-found，参数非法返回 invalid-params

import type { LogicFuncProps } from '../../router';
import { dapSessionManager } from '../../../aiRuntime/ide/dap/dapSessionManager';

/** 会话不存在错误码 */
const SESSION_NOT_FOUND = 'dap-session-not-found';

/** 参数非法错误码 */
const INVALID_PARAMS = 'invalid-params';

/** 会话不匹配错误码 */
const SESSION_MISMATCH = 'dap-session-mismatch';

/** 统一失败响应 */
interface DapQueryFail {
  ok: false;
  error: string;
  message?: string;
}

/** 查询入参（threadId 为聊天线程；缺省取活跃会话） */
interface DapQueryReq {
  threadId?: string;
  sessionId?: string;
}

/** 会话列表响应 */
interface DapSessionListResp {
  ok: true;
  sessions: unknown[];
  active: unknown | null;
}

/** 栈查询响应 */
interface DapStackResp {
  ok: true;
  stackFrames: unknown[];
}

/** 作用域查询响应 */
interface DapScopesResp {
  ok: true;
  scopes: unknown[];
}

/** 变量查询响应（平铺列表或变量树二选一） */
interface DapVariablesResp {
  ok: true;
  variables?: unknown[];
  tree?: unknown;
}

/** 组装失败响应 */
function fail(error: string, message?: string): DapQueryFail {
  return { ok: false, error, ...(message !== undefined ? { message } : {}) };
}

/** 将管理器抛出的会话类错误归一为失败响应 */
function mapSessionError(error: unknown): DapQueryFail {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes('没有调试会话')) {
    return fail(SESSION_NOT_FOUND, message);
  }
  return fail('dap-query-failed', message);
}

/**
 * 解析并校验会话（threadId 缺省取活跃会话；携带 sessionId 时交叉校验）。
 * @returns 会话摘要；不存在/不匹配时携带失败响应
 */
function resolveSessionChecked(
  req: DapQueryReq,
): { ok: true; threadId?: string } | DapQueryFail {
  const summary = dapSessionManager.getActiveSession(req.threadId);
  if (!summary) {
    return fail(SESSION_NOT_FOUND, '当前没有活跃调试会话');
  }
  if (req.sessionId && req.sessionId !== summary.id) {
    return fail(SESSION_MISMATCH, `会话 ${req.sessionId} 与当前会话 ${summary.id} 不一致`);
  }
  return { ok: true, ...(req.threadId !== undefined ? { threadId: req.threadId } : {}) };
}

/** 读取请求体（非对象回退空对象） */
function readBody(props: { requestBody?: { body?: unknown } }): Record<string, unknown> {
  const body = props?.requestBody?.body;
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

/** 收窄为字符串（非法返回 undefined） */
function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 收窄为有限数值（非法返回 undefined） */
function asOptionalNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** /ide/dap/session-list：会话列表 + 活跃会话 */
export async function handleDapSessionList(
  _props: LogicFuncProps<DapQueryReq, DapSessionListResp>,
): Promise<DapSessionListResp> {
  return {
    ok: true,
    sessions: dapSessionManager.listSessions(),
    active: dapSessionManager.getActiveSession(),
  };
}

/** /ide/dap/stack：调用栈结构化 */
export async function handleDapStack(
  props: LogicFuncProps<DapQueryReq & { dapThreadId?: number; startFrame?: number; levels?: number }, DapStackResp>,
): Promise<DapStackResp | DapQueryFail> {
  const body = readBody(props);
  const resolved = resolveSessionChecked({
    ...body,
    ...(asOptionalString(body.threadId) !== undefined ? { threadId: asOptionalString(body.threadId) } : {}),
    ...(asOptionalString(body.sessionId) !== undefined ? { sessionId: asOptionalString(body.sessionId) } : {}),
  });
  if (!resolved.ok) {
    return resolved;
  }
  try {
    const response = await dapSessionManager.stackTrace(
      asOptionalNumber(body.dapThreadId) ?? 1,
      asOptionalNumber(body.startFrame) ?? 0,
      asOptionalNumber(body.levels) ?? 20,
      resolved.threadId,
    );
    const frames = Array.isArray(response?.stackFrames)
      ? (response.stackFrames as Array<Record<string, unknown>>)
      : [];
    return { ok: true, stackFrames: frames };
  } catch (error) {
    return mapSessionError(error);
  }
}

/** /ide/dap/scopes：帧作用域结构化 */
export async function handleDapScopes(
  props: LogicFuncProps<DapQueryReq & { frameId?: number }, DapScopesResp>,
): Promise<DapScopesResp | DapQueryFail> {
  const body = readBody(props);
  const resolved = resolveSessionChecked({
    ...body,
    ...(asOptionalString(body.threadId) !== undefined ? { threadId: asOptionalString(body.threadId) } : {}),
    ...(asOptionalString(body.sessionId) !== undefined ? { sessionId: asOptionalString(body.sessionId) } : {}),
  });
  if (!resolved.ok) {
    return resolved;
  }
  const summary = dapSessionManager.getActiveSession(resolved.threadId);
  const frameId = asOptionalNumber(body.frameId) ?? summary?.frameId;
  if (frameId === undefined) {
    return fail(INVALID_PARAMS, 'frameId 缺失且当前无停止帧');
  }
  try {
    const response = await dapSessionManager.scopes(frameId, resolved.threadId);
    const scopes = Array.isArray(response?.scopes)
      ? (response.scopes as Array<Record<string, unknown>>)
      : [];
    return { ok: true, scopes };
  } catch (error) {
    return mapSessionError(error);
  }
}

/** /ide/dap/variables：变量引用平铺 / 帧变量树（深度、预算与环路防护由变量树内核承担） */
export async function handleDapVariables(
  props: LogicFuncProps<DapQueryReq & { frameId?: number; variablesReference?: number; maxDepth?: number }, DapVariablesResp>,
): Promise<DapVariablesResp | DapQueryFail> {
  const body = readBody(props);
  const resolved = resolveSessionChecked({
    ...body,
    ...(asOptionalString(body.threadId) !== undefined ? { threadId: asOptionalString(body.threadId) } : {}),
    ...(asOptionalString(body.sessionId) !== undefined ? { sessionId: asOptionalString(body.sessionId) } : {}),
  });
  if (!resolved.ok) {
    return resolved;
  }
  try {
    const reference = asOptionalNumber(body.variablesReference);
    if (reference !== undefined) {
      const response = await dapSessionManager.variables(reference, resolved.threadId);
      const variables = Array.isArray(response?.variables)
        ? (response.variables as Array<Record<string, unknown>>)
        : [];
      return { ok: true, variables };
    }
    const summary = dapSessionManager.getActiveSession(resolved.threadId);
    const frameId = asOptionalNumber(body.frameId) ?? summary?.frameId;
    if (frameId === undefined) {
      return fail(INVALID_PARAMS, 'frameId 缺失且当前无停止帧');
    }
    const tree = await dapSessionManager.variableTree(
      frameId,
      asOptionalNumber(body.maxDepth) ?? 3,
      resolved.threadId,
    );
    return { ok: true, tree };
  } catch (error) {
    return mapSessionError(error);
  }
}
