// info IDE 调试断点路由（/ide/dap/breakpoints）：设置/移除/列出源码断点
// info UI 主动点击 gutter 不弹审批卡，但必须校验 yunaWinId 对应窗口与工作区归属

import path from 'node:path';
import type { LogicFuncProps } from '../../router';
import {
  dapSessionManager,
  type DapBreakpointItem,
} from '../../../aiRuntime/ide/dap/dapSessionManager';
import { resolveDapWorkspaceRoot } from './dapAction';

/** 断点路由入参 */
export interface DapBreakpointsReq {
  op?: string;
  threadId?: string;
  file?: string;
  line?: number;
  condition?: string;
  hitCondition?: string;
  yunaWinId?: string;
}

/** 断点路由响应（pending 表示断点已暂存，待 launch 应用） */
export type DapBreakpointsResult =
  | { ok: true; pending?: boolean; breakpoints: DapBreakpointItem[] }
  | { ok: false; error: string; message?: string };

/** 参数非法错误码 */
const INVALID_PARAMS = 'invalid-params';

/** 断点操作失败错误码 */
const BREAKPOINTS_FAILED = 'dap-breakpoints-failed';

/** 组装失败响应 */
function fail(error: string, message?: string): DapBreakpointsResult {
  return { ok: false, error, ...(message !== undefined ? { message } : {}) };
}

/** 读取请求体（非对象回退空对象） */
function readBody(props: { requestBody?: { body?: unknown } }): Record<string, unknown> {
  const body = props?.requestBody?.body;
  return body && typeof body === 'object' && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {};
}

/** 收窄为非空字符串（非法返回 undefined） */
function asOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** 收窄为整数（非法返回 undefined） */
function asOptionalInteger(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) ? value : undefined;
}

/**
 * 解析工作区内绝对路径（越界返回 null）。
 * @param root 工作区根
 * @param input 相对或绝对路径
 * @returns 归一后的绝对路径；越界返回 null
 */
function resolveInsideWorkspace(root: string, input: string): string | null {
  const normalized = input.replace(/\\/g, '/');
  const absolute = path.isAbsolute(normalized)
    ? path.normalize(normalized)
    : path.resolve(root, normalized);
  const relative = path.relative(root, absolute);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return null;
  }
  return absolute;
}

/** 读取当前断点（有会话读会话表，无会话读待应用表） */
function readBreakpoints(input: {
  threadId?: string;
  file?: string;
  hasSession: boolean;
}): DapBreakpointItem[] {
  return input.hasSession
    ? dapSessionManager.listSourceBreakpoints(input.threadId, input.file)
    : dapSessionManager.listPendingBreakpoints(input.threadId ?? '', input.file);
}

/** /ide/dap/breakpoints：源码断点设置/移除/列出 */
export async function handleDapBreakpoints(
  props: LogicFuncProps<DapBreakpointsReq, DapBreakpointsResult>,
): Promise<DapBreakpointsResult> {
  const body = readBody(props);
  const op = asOptionalString(body.op);
  if (op !== 'set' && op !== 'remove' && op !== 'list') {
    return fail(INVALID_PARAMS, `未知断点操作：${String(body.op ?? '')}`);
  }
  const threadId = asOptionalString(body.threadId);
  const yunaWinId = asOptionalString(body.yunaWinId);
  const workspaceRoot = resolveDapWorkspaceRoot(yunaWinId, threadId);
  if (!workspaceRoot) {
    return fail(INVALID_PARAMS, '无法解析工作区根，请携带 yunaWinId');
  }
  const rawFile = asOptionalString(body.file);
  const file = rawFile ? resolveInsideWorkspace(workspaceRoot, rawFile) : null;
  if (rawFile && !file) {
    return fail(INVALID_PARAMS, '文件必须位于当前工作区内');
  }
  const hasSession = dapSessionManager.getActiveSession(threadId) !== null;
  if (op === 'list') {
    const breakpoints = readBreakpoints({
      ...(threadId !== undefined ? { threadId } : {}),
      ...(file ? { file } : {}),
      hasSession,
    });
    return { ok: true, ...(hasSession ? {} : { pending: true }), breakpoints };
  }
  if (!file) {
    return fail(INVALID_PARAMS, 'file 缺失');
  }
  // info 有会话时断点必须落在会话工作目录内，防跨窗口改写他人调试会话
  const sessionCwd = hasSession ? dapSessionManager.getActiveSession(threadId)?.cwd : undefined;
  if (sessionCwd && !resolveInsideWorkspace(sessionCwd, file)) {
    return fail(INVALID_PARAMS, '文件不属于当前调试会话工作区');
  }
  const line = asOptionalInteger(body.line);
  if (line === undefined || line < 1) {
    return fail(INVALID_PARAMS, 'line 非法');
  }
  try {
    if (op === 'set') {
      await dapSessionManager.setBreakpoint(
        file,
        line,
        asOptionalString(body.condition),
        asOptionalString(body.hitCondition),
        threadId,
      );
    } else {
      await dapSessionManager.removeBreakpoint(file, line, threadId);
    }
    const breakpoints = readBreakpoints({
      ...(threadId !== undefined ? { threadId } : {}),
      file,
      hasSession,
    });
    return { ok: true, ...(hasSession ? {} : { pending: true }), breakpoints };
  } catch (error) {
    return fail(BREAKPOINTS_FAILED, error instanceof Error ? error.message : String(error));
  }
}
