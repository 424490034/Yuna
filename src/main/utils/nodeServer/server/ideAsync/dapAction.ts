// info IDE 调试执行路由（/ide/dap/action）：动作白名单 + 服务端审批 + 复用调试工具执行器
// info 禁止信任客户端 processApproved / workspaceRoot：工作区根由窗口与会话登记表解析

import type { LogicFuncProps } from '../../router';
import {
  dapSessionManager,
  type DapProcessApprovalRequest,
} from '../../../aiRuntime/ide/dap/dapSessionManager';
import {
  resolveDebugDeviceApprovalTier,
  runDapToolAction,
  type DapToolActionInput,
} from '../../../aiRuntime/ide/dap/dapToolSession';
import {
  pushIdeChatEvent,
  readIdeInteractionSettings,
  resolveToolGateDecision,
  type IdeInteractionContext,
} from '../../../aiRuntime/ide/chat/ideChatService';
import { waitToolApproval } from '../../../aiRuntime/ide/chat/agentInteractionCore';
import { readIdeWorkspaceRoot } from './workspaceSnapshot';
import { readIdeRootForWindow } from './workspaceWindowRoots';

/** 调试工具动作白名单（与 dapToolSession 动作集一一对应） */
const DAP_TOOL_ACTIONS: ReadonlySet<string> = new Set(
  ('launch attach set_breakpoint remove_breakpoint set_instruction_breakpoint remove_instruction_breakpoint ' +
    'data_breakpoint_info set_data_breakpoint remove_data_breakpoint continue step_over step_in step_out pause ' +
    'evaluate threads stack_trace scopes variables disassemble read_memory write_memory modules loaded_sources ' +
    'custom_request output sessions terminate').split(' '),
);

/** 参数白名单（camelCase 目标键；processApproved/workspaceRoot 不在白名单内） */
const PARAM_KEYS: ReadonlySet<string> = new Set(
  ('program args adapter cwd file line functionName name condition hitCondition expression context frameId ' +
    'scopeId variableRef pid port host levels memoryReference instructionReference count data dataId accessType ' +
    'command arguments offset instructionCount instructionOffset resolveSymbols allowPartial startModule ' +
    'moduleCount timeoutSec').split(' '),
);

/** 路由错误码 */
const ERR = {
  invalidParams: 'invalid-params',
  sessionNotFound: 'dap-session-not-found',
  sessionMismatch: 'dap-session-mismatch',
  approvalDenied: 'dap-approval-denied',
  actionFailed: 'dap-action-failed',
} as const;

/** 审批决策超时（毫秒，超时按拒绝结算） */
const APPROVAL_TIMEOUT_MS = 300_000;

/** 执行路由入参 */
export interface DapActionReq {
  threadId?: string;
  sessionId?: string;
  action?: string;
  params?: Record<string, unknown>;
  yunaWinId?: string;
}

/** 执行结果：成功返回 text/details 信封，失败返回错误码 */
export type DapActionResult =
  | { ok: true; result: { text: string; details?: Record<string, unknown> } }
  | { ok: false; error: string; message?: string };

/** 组装失败响应 */
function fail(error: string, message?: string): DapActionResult {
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

/**
 * 解析工作区根（服务端唯一来源）：窗口根优先，其次会话 cwd，最后全局工作区。
 * @param yunaWinId 宿主窗口 id
 * @param threadId 聊天线程
 * @returns 工作区根；无法解析返回 null
 */
export function resolveDapWorkspaceRoot(yunaWinId?: string, threadId?: string): string | null {
  if (yunaWinId) {
    return readIdeRootForWindow(yunaWinId);
  }
  const sessionCwd = threadId ? dapSessionManager.getActiveSession(threadId)?.cwd : undefined;
  return sessionCwd ?? readIdeWorkspaceRoot() ?? null;
}

/**
 * 走审批门等待用户决策（规则引擎 → 审批卡 → 超时/中止 fail-closed）。
 * @param input 审批入参
 * @returns 是否放行
 */
async function requestDapApproval(input: {
  yunaWinId: string;
  threadId: string;
  action: string;
  command?: string;
}): Promise<boolean> {
  const command = input.command ?? `debug ${input.action}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), APPROVAL_TIMEOUT_MS);
  try {
    const safety = readIdeInteractionSettings();
    const interaction: IdeInteractionContext = {
      yunaWinId: input.yunaWinId, threadId: input.threadId, signal: controller.signal,
      confirmWrites: safety.confirmWrites, mistakeLimitEnabled: safety.mistakeLimitEnabled,
      mistakeThreshold: safety.mistakeThreshold, safety,
    };
    const decision = resolveToolGateDecision(interaction, 'debug', { action: input.action });
    if (decision.action !== 'ask') {
      return decision.action === 'pass';
    }
    return await waitToolApproval({
      threadId: input.threadId,
      signal: controller.signal,
      emit: (req) =>
        pushIdeChatEvent(input.yunaWinId, {
          type: 'tool_approval_request',
          threadId: input.threadId,
          ...(req as Record<string, unknown>),
          toolName: 'debug',
          command,
        }),
      toolName: 'debug',
      command,
      decisionTimeoutMs: APPROVAL_TIMEOUT_MS,
    });
  } catch {
    // info 审批链路异常按拒绝结算（不静默放行）
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** 读取动作参数（snake/camel 归一 + 白名单收窄；审批与工作区根字段不透传） */
function readActionParams(raw: unknown): Partial<DapToolActionInput> {
  const source =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    const camel = key.replace(/_([a-z])/g, (_match, char: string) => char.toUpperCase());
    const target = camel;
    if (!PARAM_KEYS.has(target)) {
      continue;
    }
    const arrayOfStrings =
      Array.isArray(value) && value.every((entry) => typeof entry === 'string');
    const plainObject =
      value !== null && typeof value === 'object' && !Array.isArray(value);
    if (
      typeof value === 'string' ||
      typeof value === 'boolean' ||
      (typeof value === 'number' && Number.isFinite(value)) ||
      arrayOfStrings ||
      (target === 'arguments' && plainObject)
    ) {
      result[target] = value;
    }
  }
  return result as Partial<DapToolActionInput>;
}

/** 解析工具结果信封（success=false 归一为执行失败） */
function parseToolResult(raw: string): DapActionResult {
  try {
    const parsed = JSON.parse(raw) as { text?: unknown; details?: unknown };
    const text = typeof parsed.text === 'string' ? parsed.text : raw;
    const details =
      parsed.details && typeof parsed.details === 'object' && !Array.isArray(parsed.details)
        ? (parsed.details as Record<string, unknown>)
        : undefined;
    if (details && details.success === false) {
      return fail(ERR.actionFailed, text);
    }
    return { ok: true, result: { text, ...(details !== undefined ? { details } : {}) } };
  } catch {
    // info 信封解析失败：按原始文本返回，避免吞掉适配器输出
    return { ok: true, result: { text: raw } };
  }
}

/** /ide/dap/action：服务端审批后执行调试动作 */
export async function handleDapAction(
  props: LogicFuncProps<DapActionReq, DapActionResult>,
): Promise<DapActionResult> {
  const body = readBody(props);
  const threadId = asOptionalString(body.threadId);
  const sessionId = asOptionalString(body.sessionId);
  const yunaWinId = asOptionalString(body.yunaWinId);
  const action = asOptionalString(body.action);
  if (!action || !DAP_TOOL_ACTIONS.has(action)) {
    return fail(ERR.invalidParams, `未知调试动作：${String(body.action ?? '')}`);
  }
  const readonly = resolveDebugDeviceApprovalTier({ action }) === 'read';
  // info launch/attach 不要求已有会话；其余动作必须命中会话并交叉校验 sessionId
  if (action !== 'launch' && action !== 'attach') {
    const summary = dapSessionManager.getActiveSession(threadId);
    if (!summary) {
      return fail(ERR.sessionNotFound, '当前没有活跃调试会话');
    }
    if (sessionId && sessionId !== summary.id) {
      return fail(ERR.sessionMismatch, `会话 ${sessionId} 与当前会话 ${summary.id} 不一致`);
    }
  }
  const workspaceRoot = resolveDapWorkspaceRoot(yunaWinId, threadId);
  if (!workspaceRoot) {
    return fail(ERR.invalidParams, '无法解析工作区根，请携带 yunaWinId');
  }
  // info 执行类动作必须在服务端审批通道下放行；无窗口身份即无审批通道，fail-closed
  if (!readonly) {
    if (!yunaWinId) {
      return fail(ERR.approvalDenied, '缺少窗口身份，无法发起调试审批');
    }
    const approved = await requestDapApproval({ yunaWinId, threadId: threadId ?? '', action });
    if (!approved) {
      return fail(ERR.approvalDenied, '用户未批准此次调试操作');
    }
  }
  const raw = await runDapToolAction({
    threadId: threadId ?? '',
    workspaceRoot,
    action,
    ...readActionParams(body.params),
    processApproved: true,
    ...(yunaWinId
      ? {
          approveReverseRequest: (request: DapProcessApprovalRequest) =>
            requestDapApproval({ yunaWinId, threadId: threadId ?? '', action: request.action, command: `${request.action} ${request.summary}` }),
        }
      : {}),
  });
  return parseToolResult(raw);
}
