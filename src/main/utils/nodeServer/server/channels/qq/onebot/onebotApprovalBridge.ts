/**
 * onebotApprovalBridge — OneBot 审批/提问卡片转发桥
 *
 * 登记待处理交互并发送 IM 卡片，解析管理员回复回填 RPC；
 * 同一会话串行处理，超时自动拒绝并清理，依赖全部可注入便于单测。
 */

import type { ChannelInteractionRelayRequest } from '../../channelTurnBridgeCore';
import {
  APPROVAL_BRIDGE_TIMEOUT_MS,
  APPROVAL_OVERLAP_TEXT,
  APPROVAL_TIMEOUT_TEXT,
  APPROVAL_UNAUTHORIZED_TEXT,
  buildAnswerArgs,
  buildMismatchText,
  buildRejectArgs,
  canOperate,
  formatApprovalCard,
  parseCommand,
  type ApprovalBridgeRole,
  type ApprovalRegisterResult,
  type ApprovalReplyResult,
  type PendingInteraction,
} from './onebotApprovalBridgeCore';

export {
  APPROVAL_BRIDGE_TIMEOUT_MS,
  APPROVAL_OVERLAP_TEXT,
  APPROVAL_TIMEOUT_TEXT,
  APPROVAL_UNAUTHORIZED_TEXT,
  type ApprovalBridgeRole,
  type ApprovalRegisterResult,
  type ApprovalReplyResult,
} from './onebotApprovalBridgeCore';

/** 桥接依赖（可注入便于单测） */
export interface ApprovalBridgeDeps {
  /** 发送文本卡片 */
  sendCard: (chatId: string, text: string) => Promise<void>;
  /** 回填交互门 RPC */
  respond: (action: string, args: unknown[]) => Promise<unknown>;
  /** 当前时间源 */
  now: () => number;
  /** 等待时长（毫秒，默认 5 分钟） */
  timeoutMs?: number;
}

/** 桥接句柄 */
export interface ApprovalBridge {
  /** 登记交互并发送卡片 */
  register: (request: ChannelInteractionRelayRequest) => Promise<ApprovalRegisterResult>;
  /** 解析用户回复并回填 */
  resolveReply: (
    chatId: string,
    userId: string,
    text: string,
    role: ApprovalBridgeRole,
  ) => Promise<ApprovalReplyResult>;
  /** 该会话是否存在待处理的审批/提问（用于绕过群聊 @ 门禁） */
  hasPending: (chatId: string) => boolean;
  /** 清理全部计时器 */
  dispose: () => void;
}

/** 创建审批/提问卡片转发桥 */
export function createApprovalBridge(deps: ApprovalBridgeDeps): ApprovalBridge {
  // info 待处理交互（按 chatId 串行）
  const pending = new Map<string, PendingInteraction>();
  // info 实际等待时长
  const timeoutMs = deps.timeoutMs ?? APPROVAL_BRIDGE_TIMEOUT_MS;

  /** 安全发送卡片，失败不影响轮次 */
  const safeSendCard = async (chatId: string, text: string): Promise<void> => {
    try {
      await deps.sendCard(chatId, text);
    } catch {
      // info 卡片发送失败仅降级，不阻塞交互
    }
  };

  /** 执行 RPC 回填，失败不影响清理 */
  const safeRespond = async (action: string, args: unknown[]): Promise<boolean> => {
    try {
      await deps.respond(action, args);
      return true;
    } catch {
      return false;
    }
  };

  /** 超时自动拒绝并清理 */
  const expire = async (entry: PendingInteraction): Promise<void> => {
    if (pending.get(entry.chatId) !== entry) {
      return;
    }
    pending.delete(entry.chatId);
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    const [action, args] = buildRejectArgs(entry);
    await safeRespond(action, args);
    await safeSendCard(entry.chatId, APPROVAL_TIMEOUT_TEXT);
  };

  /** 登记交互并发送卡片 */
  const register = async (
    request: ChannelInteractionRelayRequest,
  ): Promise<ApprovalRegisterResult> => {
    if (pending.has(request.chatId)) {
      const rejected: PendingInteraction = {
        type: request.type,
        chatId: request.chatId,
        expiresAt: deps.now() + timeoutMs,
        ...(request.requestId ? { requestId: request.requestId } : {}),
        ...(request.approvalId ? { approvalId: request.approvalId } : {}),
      };
      const [action, args] = buildRejectArgs(rejected);
      await safeRespond(action, args);
      await safeSendCard(request.chatId, APPROVAL_OVERLAP_TEXT);
      return 'rejected_overlap';
    }
    const entry: PendingInteraction = {
      type: request.type,
      chatId: request.chatId,
      expiresAt: deps.now() + timeoutMs,
      ...(request.requestId ? { requestId: request.requestId } : {}),
      ...(request.approvalId ? { approvalId: request.approvalId } : {}),
      ...(request.questionId ? { questionId: request.questionId } : {}),
    };
    entry.timer = setTimeout(() => {
      void expire(entry);
    }, timeoutMs);
    pending.set(request.chatId, entry);
    await safeSendCard(request.chatId, formatApprovalCard(request, timeoutMs));
    return 'pending';
  };

  /** 解析回复并回填 */
  const resolveReply = async (
    chatId: string,
    _userId: string,
    text: string,
    role: ApprovalBridgeRole,
  ): Promise<ApprovalReplyResult> => {
    const command = parseCommand(text);
    if (!command) {
      return { handled: false };
    }
    const entry = pending.get(chatId);
    if (!entry) {
      return { handled: false };
    }
    if (!canOperate(role)) {
      return { handled: true, reply: APPROVAL_UNAUTHORIZED_TEXT };
    }
    if (command.kind === 'approve' || command.kind === 'deny') {
      if (entry.type !== 'tool_approval') {
        return { handled: true, reply: buildMismatchText(entry) };
      }
      pending.delete(chatId);
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
      const approved = command.kind === 'approve';
      await safeRespond('agent:toolApprovalRespond', [
        { approvalId: entry.approvalId, approved },
      ]);
      return {
        handled: true,
        reply: approved ? '已批准，本轮将继续执行。' : '已拒绝，本轮已终止该操作。',
      };
    }
    if (entry.type === 'tool_approval') {
      return { handled: true, reply: buildMismatchText(entry) };
    }
    const answer = command.text ?? '';
    if (!answer) {
      return { handled: true, reply: '请回复 /answer <内容>。' };
    }
    pending.delete(chatId);
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    const [action, args] = buildAnswerArgs(entry, answer);
    await safeRespond(action, args);
    return { handled: true, reply: '已收到回答，本轮将继续。' };
  };

  /** 清理全部计时器 */
  const dispose = (): void => {
    for (const entry of pending.values()) {
      if (entry.timer) {
        clearTimeout(entry.timer);
      }
    }
    pending.clear();
  };

  /** 该会话是否存在待处理的审批/提问 */
  const hasPending = (chatId: string): boolean => pending.has(chatId);

  return { register, resolveReply, hasPending, dispose };
}
