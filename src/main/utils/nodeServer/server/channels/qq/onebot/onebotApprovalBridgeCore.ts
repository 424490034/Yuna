/**
 * onebotApprovalBridgeCore — 审批/提问转发纯逻辑
 *
 * 提供卡片文案、回复指令解析与 RPC 回填参数构造，不含计时器与 IO。
 */

import type { ChannelInteractionRelayRequest } from '../../channelTurnBridgeCore';

/** 默认等待时长（5 分钟） */
export const APPROVAL_BRIDGE_TIMEOUT_MS = 300_000;

/** 重叠提示文案 */
export const APPROVAL_OVERLAP_TEXT =
  '当前会话已有待处理的审批或提问，请先回复 /approve、/deny 或 /answer <内容>。';

/** 超时提示文案 */
export const APPROVAL_TIMEOUT_TEXT = '[超时] 待处理的审批或提问已自动拒绝。';

/** 无权限提示文案 */
export const APPROVAL_UNAUTHORIZED_TEXT = '无权限，仅超管或管理员可操作。';

/** 回填未生效提示文案 */
export const APPROVAL_RESPOND_FAILED_TEXT = '操作未生效或已过期，请重试。';

/** 无待处理交互时的回复文案 */
export const APPROVAL_NO_PENDING_TEXT = '当前无待处理审批。';

/** 角色（由调用方解析后传入） */
export type ApprovalBridgeRole = 'owner' | 'admin' | 'guest';

/** 注册结果 */
export type ApprovalRegisterResult = 'pending' | 'rejected_overlap';

/** 回复处理结果 */
export interface ApprovalReplyResult {
  /** 是否已接管该消息 */
  handled: boolean;
  /** 回复给用户的确认文案 */
  reply?: string;
}

/** 待处理交互 */
export interface PendingInteraction {
  /** 交互类型 */
  type: ChannelInteractionRelayRequest['type'];
  /** 外部会话 id */
  chatId: string;
  /** 请求 id */
  requestId?: string;
  /** 审批 id */
  approvalId?: string;
  /** 首个字段 id */
  questionId?: string;
  /** 选择题选项映射 */
  options?: { label: string; value: string }[];
  /** 过期时间戳 */
  expiresAt: number;
  /** 超时计时器 */
  timer?: ReturnType<typeof setTimeout>;
}

/** 回复指令解析结果 */
export interface ParsedCommand {
  /** 指令类型 */
  kind: 'approve' | 'deny' | 'answer';
  /** answer 内容 */
  text?: string;
}

/** 解析回复指令 */
export function parseCommand(text: string): ParsedCommand | null {
  const trimmed = text.trim();
  if (/^\/approve$/i.test(trimmed)) {
    return { kind: 'approve' };
  }
  if (/^\/deny$/i.test(trimmed)) {
    return { kind: 'deny' };
  }
  const answer = /^\/answer(?:\s+([\s\S]*))?$/i.exec(trimmed);
  if (answer) {
    return { kind: 'answer', text: (answer[1] ?? '').trim() };
  }
  return null;
}

/** 判断角色是否有操作权限 */
export function canOperate(role: ApprovalBridgeRole): boolean {
  return role === 'owner' || role === 'admin';
}

/** 构造卡片文案 */
export function formatApprovalCard(
  request: ChannelInteractionRelayRequest,
  timeoutMs: number,
): string {
  const minutes = Math.max(1, Math.round(timeoutMs / 60_000));
  if (request.type === 'tool_approval') {
    const toolName = request.toolName || '未知工具';
    const summary = request.summary || '无参数摘要';
    return `[审批] 工具 ${toolName} 请求执行\n${summary}\n回复 /approve 或 /deny（${minutes} 分钟内有效）`;
  }
  const question = request.question || '请补充信息';
  return `[提问] ${question}\n回复 /answer <内容>`;
}

/** 构造拒绝回填参数 */
export function buildRejectArgs(pending: PendingInteraction): [string, unknown[]] {
  if (pending.type === 'tool_approval') {
    return [
      'agent:toolApprovalRespond',
      [{ approvalId: pending.approvalId, approved: false }],
    ];
  }
  if (pending.type === 'user_input') {
    return [
      'agent:userInputRespond',
      [{ requestId: pending.requestId, aborted: true }],
    ];
  }
  return [
    'plan:toolQuestionRespond',
    [{ requestId: pending.requestId, answerText: '', skipped: true }],
  ];
}

/** 构造回答回填参数 */
export function buildAnswerArgs(
  pending: PendingInteraction,
  answer: string,
): [string, unknown[]] {
  if (pending.type === 'user_input') {
    const key = pending.questionId || 'answer';
    const mapped = pending.options?.find((option) => option.label === answer.trim());
    return [
      'agent:userInputRespond',
      [{ requestId: pending.requestId, data: { [key]: mapped?.value ?? answer } }],
    ];
  }
  return [
    'plan:toolQuestionRespond',
    [{ requestId: pending.requestId, answerText: answer }],
  ];
}

/** 指令与类型不匹配时的提示 */
export function buildMismatchText(pending: PendingInteraction): string {
  return pending.type === 'tool_approval'
    ? '当前待处理的是审批，请回复 /approve 或 /deny。'
    : '当前待处理的是提问，请回复 /answer <内容>。';
}
