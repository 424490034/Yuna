// info 终端域 ACP 事件桥：回合登记 + 权限卡 + 事件分发（映射纯函数见 terminalAcpEventMap）
// info 不新增渲染通道：统一经 ide-chat:event 推送到发起窗口（与内置 agent 事件同形消费）

import type { AcpEventPayload } from '../../../../../shared/types/codeCliAcp';
import type { CodeCli } from '../../../../../shared/types/codeCli';
import { mapTerminalAcpEvent, type TerminalAcpEventMapState } from './terminalAcpEventMap';
import { syncTerminalAcpPermissions } from './terminalAcpPermissionBridge';

// info 映射函数对外再导出（终端路由测试与调试入口）
export { mapTerminalAcpEvent } from './terminalAcpEventMap';

/** 审批请求载荷（与内置 agent tool_approval_request 字段同形） */
export interface TerminalAcpApprovalRequest {
  // info 审批 id（chat:respond 回执键）
  approvalId: string;
  // info 审批卡标题（工具/权限类别）
  toolName: string;
  // info 命令文本（存在时）
  command?: string;
  // info 目标路径（存在时）
  path?: string;
  // info 动作摘要（存在时）
  detail?: string;
}

/** 事件桥依赖（生产懒加载；测试注入替身） */
export interface TerminalAcpBridgeDeps {
  // info 推送到发起窗口
  emit: (yunaWinId: string, payload: Record<string, unknown>) => void;
  // info 挂起审批等待（用户响应/中止后收敛）
  waitApproval: (params: {
    threadId: string;
    signal: AbortSignal;
    toolName: string;
    detail?: string;
    emit: (request: TerminalAcpApprovalRequest) => void;
  }) => Promise<boolean>;
  // info 释放已失效的审批等待（权限列表移除/超时）
  releaseApproval: (approvalId: string) => void;
  // info ACP 权限应答
  answerPermission: (params: { threadId: string; toolCallId: string; optionId: string; epoch: number }) => boolean;
  // info 清除路由层活跃回合标记
  clearTurn: (threadId: string) => void;
}

/** 单线程桥接回合状态 */
export interface TerminalAcpBridgeTurnState extends TerminalAcpEventMapState {
  // info 发起窗口 id
  yunaWinId: string;
  // info 绑定 CLI
  cliId: CodeCli;
  // info toolCallId → 挂起审批（去重 + 失效清理）
  approvals: Map<string, { approvalId: string | null }>;
  // info 回合中止控制器（解锁审批等待）
  controller: AbortController;
}

/** 回合启动参数 */
export interface TerminalAcpTurnParams {
  threadId: string;
  yunaWinId: string;
  cliId: CodeCli;
}

/** 活跃桥接回合表 */
const turns = new Map<string, TerminalAcpBridgeTurnState>();

/** 桥接依赖覆盖（测试注入） */
let depsOverride: Partial<TerminalAcpBridgeDeps> | null = null;

/** 事件 tap 是否已注册（幂等） */
let tapRegistered = false;

/** 创建桥接回合状态 */
export function createTerminalAcpBridgeTurn(params: TerminalAcpTurnParams): TerminalAcpBridgeTurnState {
  return {
    threadId: params.threadId,
    yunaWinId: params.yunaWinId,
    cliId: params.cliId,
    // info 正文从零累积（message_delta 驱动；用户消息已独立落库）
    text: '',
    aborted: false,
    toolNames: new Map(),
    settledTools: new Set(),
    approvals: new Map(),
    controller: new AbortController(),
  };
}

/** 登记桥接回合（覆盖同线程旧状态） */
export function trackTerminalAcpTurn(params: TerminalAcpTurnParams): TerminalAcpBridgeTurnState {
  const state = createTerminalAcpBridgeTurn(params);
  turns.set(params.threadId, state);
  return state;
}

/** 注销桥接回合（返回是否存在） */
export function forgetTerminalAcpTurn(threadId: string): boolean {
  const state = turns.get(threadId);
  if (!state) {
    return false;
  }
  turns.delete(threadId);
  state.controller.abort();
  return true;
}

/** 标记用户中止（终态映射 done，不再弹错误气泡） */
export function markTerminalAcpAborted(threadId: string): void {
  const state = turns.get(threadId);
  if (state) {
    state.aborted = true;
  }
}

/** 回合是否已被用户中止 */
export function isTerminalAcpAborted(threadId: string): boolean {
  return turns.get(threadId)?.aborted === true;
}

/** 握手期中止收敛：推 done 并清理回合（首包未派发） */
export function settleTerminalAcpAborted(threadId: string): void {
  const state = turns.get(threadId);
  if (!state) {
    return;
  }
  const deps = resolveBridgeDeps();
  deps.emit(state.yunaWinId, { type: 'done', threadId, text: state.text });
  forgetTerminalAcpTurn(threadId);
  deps.clearTurn(threadId);
}

/** 注册 ACP 事件 tap（幂等；测试可注入依赖覆盖） */
export function registerTerminalAcpEventBridge(overrides?: Partial<TerminalAcpBridgeDeps>): void {
  if (overrides) {
    depsOverride = { ...(depsOverride ?? {}), ...overrides };
  }
  if (tapRegistered) {
    return;
  }
  tapRegistered = true;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const acp = require('../ai/codeCliAcp') as typeof import('../ai/codeCliAcp');
  acp.addAcpEventTap((payload) => handleTerminalAcpEvent(payload));
}

/** 处理一条 ACP 事件（未登记的线程直接忽略） */
export function handleTerminalAcpEvent(payload: AcpEventPayload, deps?: TerminalAcpBridgeDeps): void {
  const state = turns.get(payload.threadId);
  if (!state) {
    return;
  }
  const resolved = deps ?? resolveBridgeDeps();
  if (payload.lifecycle?.kind === 'permission_pending') {
    syncTerminalAcpPermissions(state, payload.lifecycle.list, resolved);
    return;
  }
  for (const event of mapTerminalAcpEvent(state, payload)) {
    resolved.emit(state.yunaWinId, event);
  }
  if (isTerminalPayload(payload)) {
    forgetTerminalAcpTurn(payload.threadId);
    resolved.clearTurn(payload.threadId);
  }
}

/** 终态事件判定（turn_finished / 连接 error） */
function isTerminalPayload(payload: AcpEventPayload): boolean {
  const life = payload.lifecycle;
  return life?.kind === 'turn_finished' || (life?.kind === 'state_change' && life.state === 'error');
}

/** 解析生产依赖（懒加载，避免模块加载期建立 electron/进程依赖链） */
function resolveBridgeDeps(): TerminalAcpBridgeDeps {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const acp = require('../ai/codeCliAcp') as typeof import('../ai/codeCliAcp');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ideChat = require('../../../aiRuntime/ide/chat/ideChatService') as typeof import('../../../aiRuntime/ide/chat/ideChatService');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const interactions = require('../../../aiRuntime/ide/chat/agentInteractionCore') as typeof import('../../../aiRuntime/ide/chat/agentInteractionCore');
  const base: TerminalAcpBridgeDeps = {
    emit: (yunaWinId, payload) => ideChat.pushIdeChatEvent(yunaWinId, payload),
    waitApproval: (params) =>
      interactions.waitToolApproval({
        threadId: params.threadId,
        signal: params.signal,
        toolName: params.toolName,
        ...(params.detail ? { detail: params.detail } : {}),
        emit: params.emit,
      }),
    releaseApproval: (approvalId) => {
      interactions.resolveToolApproval(approvalId, false);
    },
    answerPermission: (params) =>
      acp.acpAnswerTerminalPermission(
        params.threadId,
        params.toolCallId,
        params.optionId,
        params.epoch,
      ),
    clearTurn: (threadId) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const routing = require('./terminalAcpRouting') as typeof import('./terminalAcpRouting');
      routing.clearTerminalAcpTurn(threadId);
    },
  };
  return depsOverride ? { ...base, ...depsOverride } : base;
}
