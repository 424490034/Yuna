/**
 * channelTurnBridgeCore — 渠道线程事件桥纯核心
 *
 * 负责事件载荷读取、正文兜底策略与交互门自动拒绝参数构造；
 * 不含订阅、计时器与出站调用，便于独立单测。
 */

import type { ChannelAdapter, StreamChunk } from './types';
import type { IdeChatRpcResp } from '../ideAsync/chatRpc';
import { fieldQuestions } from '../../../../../shared/ide/askForm/data';
import type { HtmlForm } from '../../../../../shared/ide/askForm/types';

/** 单轮默认超时（毫秒） */
export const CHANNEL_TURN_TIMEOUT_MS = 10 * 60 * 1000;

/** 错误兜底文案 */
export const CHANNEL_TURN_ERROR_TEXT = '抱歉，处理消息时出错了，请稍后重试。';

/** 空正文兜底文案 */
export const CHANNEL_TURN_EMPTY_TEXT = '抱歉，本轮没有生成有效回复。';

/** 超时兜底文案 */
export const CHANNEL_TURN_TIMEOUT_TEXT = '抱歉，本轮处理超时，请稍后重试。';

/** 结束原因 */
export type ChannelTurnBridgeKind = 'done' | 'error' | 'timeout';

/** 交互门类型 */
export type ChannelInteractionEventType =
  | 'tool_approval_request'
  | 'user_input_request'
  | 'plan_question_request';

/** 交互门转发请求（渠道侧注册卡片用） */
export interface ChannelInteractionRelayRequest {
  /** 交互类型（去除 request 后缀） */
  type: 'tool_approval' | 'user_input' | 'plan_question';
  /** 外部会话 id */
  chatId: string;
  /** 审批 id（tool_approval 必填） */
  approvalId?: string;
  /** 请求 id（user_input / plan_question 必填） */
  requestId?: string;
  /** 工具名（tool_approval） */
  toolName?: string;
  /** 参数摘要（tool_approval） */
  summary?: string;
  /** 问题文本（user_input / plan_question） */
  question?: string;
  /** 首个字段 id（user_input 回填 data 用） */
  questionId?: string;
  /** 选择题选项映射（user_input 回填时按标签找值） */
  options?: { label: string; value: string }[];
}

/** 交互门转发函数：返回 true 表示已接管，不再自动拒绝 */
export type ChannelInteractionRelay = (
  request: ChannelInteractionRelayRequest,
  adapter: ChannelAdapter,
) => Promise<boolean>;

/** 支持交互门转发的适配器最小接口 */
export interface ChannelInteractionRelayAdapter {
  /** 转发审批/提问并由渠道侧等待用户回复 */
  relayApprovalInteraction?: (
    request: ChannelInteractionRelayRequest,
  ) => Promise<boolean>;
}

/** 桥接结果 */
export interface ChannelTurnBridgeResult {
  /** 是否正常完成 */
  ok: boolean;
  /** 最终出站文本 */
  text: string;
  /** 记录到的错误信息 */
  error?: string;
  /** 是否因超时结束 */
  timedOut?: boolean;
}

/** 桥接依赖（可注入便于单测） */
export interface ChannelTurnBridgeDeps {
  /** 订阅线程事件 */
  subscribe: (
    threadId: string,
    sink: (payload: unknown) => void,
  ) => () => void;
  /** 批量出站 */
  collectAndSend: (
    chunks: StreamChunk[],
    adapter: ChannelAdapter,
    chatId: string,
    options?: { suppressVoice?: boolean },
  ) => Promise<void>;
  /** 无窗口聊天 RPC 分发 */
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<IdeChatRpcResp>;
  /** 交互门转发（可选；存在且接管时不自动拒绝） */
  relayInteraction?: ChannelInteractionRelay;
  /** 延迟一 tick 执行（规避等待器注册竞态） */
  scheduleTick: (fn: () => void) => void;
  /** 装载超时计时器 */
  scheduleTimeout: (fn: () => void, ms: number) => unknown;
  /** 清理计时器 */
  clearTimer: (handle: unknown) => void;
}

/** 桥接构造参数 */
export interface ChannelTurnEventBridgeOptions {
  /** 线程 id */
  threadId: string;
  /** 渠道窗口 id */
  yunaWinId: string;
  /** 外部会话 id */
  externalChatId: string;
  /** 渠道适配器 */
  adapter: ChannelAdapter;
  /** 超时毫秒 */
  timeoutMs: number;
  /**
   * 交互门策略（缺省 reject）。
   * - reject：转发给渠道，未接管时自动拒绝（渠道单轮语义）
   * - hold：既不转发也不拒绝，保持挂起等待（superagent 无头轮等宿主窗口呈现处理）
   */
  gatePolicy?: 'reject' | 'hold';
  /** 依赖（缺省使用默认实现） */
  deps?: ChannelTurnBridgeDeps;
}

/** 判断是否为普通对象 */
export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }
  return value as Record<string, unknown>;
}

/** 读取非空字符串字段 */
export function readText(
  record: Record<string, unknown>,
  key: string,
): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

/** 判断事件是否来自子代理 */
export function isSubagentEvent(record: Record<string, unknown>): boolean {
  return (
    readText(record, 'agentId') !== '' ||
    readText(record, 'parentToolCallId') !== ''
  );
}

/** 判断正文是否为结构化助手载荷（避免把 JSON 直接发给用户） */
export function isStructuredPayload(text: string): boolean {
  const trimmed = text.trim();
  return trimmed.startsWith('{') && trimmed.includes('_asyncAssistant');
}

/** 读取交互门请求 id */
function readInteractionRequestId(record: Record<string, unknown>): string {
  const direct = readText(record, 'requestId');
  if (direct) {
    return direct;
  }
  const requestRecord = asRecord(record.request);
  return requestRecord ? readText(requestRecord, 'requestId') : '';
}

/** 解析最终出站文本（正文优先，其次按结束原因兜底） */
export function resolveBridgeOutboundText(params: {
  text: string;
  error: string;
  kind: ChannelTurnBridgeKind;
}): string {
  const { text, error, kind } = params;
  if (text.trim()) {
    return text;
  }
  if (kind === 'timeout') {
    return CHANNEL_TURN_TIMEOUT_TEXT;
  }
  if (kind === 'error' || error) {
    return CHANNEL_TURN_ERROR_TEXT;
  }
  return CHANNEL_TURN_EMPTY_TEXT;
}

/** 构造批量出站分片（无增量时以兜底文本补一条） */
export function buildOutboundChunks(
  chunks: readonly StreamChunk[],
  text: string,
): StreamChunk[] {
  return chunks.length > 0
    ? [...chunks]
    : [{ type: 'text-delta', textDelta: text }];
}

/** 提取交互门转发请求（审批取工具名/摘要，提问取首个问题） */
export function buildInteractionRelayRequest(params: {
  record: Record<string, unknown>;
  type: ChannelInteractionEventType;
  chatId: string;
}): ChannelInteractionRelayRequest {
  const { record, type, chatId } = params;
  if (type === 'tool_approval_request') {
    const approvalId = readText(record, 'approvalId');
    const toolName = readText(record, 'toolName');
    const summary =
      readText(record, 'detail') ||
      readText(record, 'command') ||
      readText(record, 'path');
    return {
      type: 'tool_approval',
      chatId,
      ...(approvalId ? { approvalId } : {}),
      ...(toolName ? { toolName } : {}),
      ...(summary ? { summary } : {}),
    };
  }
  if (type === 'user_input_request') {
    const requestId = readInteractionRequestId(record);
    const request = asRecord(record.request);
    const form = request ? (request.form as HtmlForm | undefined) : undefined;
    let question = '';
    let questionId = '';
    let options: { label: string; value: string }[] = [];
    if (form) {
      const questions = fieldQuestions(form);
      for (const field of form.fields) {
        if (!field.name) {
          continue;
        }
        question = questions.get(field) ?? '';
        questionId = field.name;
        if (field.kind === 'choice') {
          options = field.options.map((option) => ({
            label: option.label.map((span) => span.text).join(''),
            value: option.value,
          }));
        }
        break;
      }
    }
    if (!question) {
      question = readText(record, 'question');
    }
    return {
      type: 'user_input',
      chatId,
      ...(requestId ? { requestId } : {}),
      ...(question ? { question } : {}),
      ...(questionId ? { questionId } : {}),
      ...(options.length > 0 ? { options } : {}),
    };
  }
  const requestId = readText(record, 'requestId');
  const questionRecord = asRecord(record.question);
  const question = questionRecord
    ? readText(questionRecord, 'text')
    : readText(record, 'question');
  return {
    type: 'plan_question',
    chatId,
    ...(requestId ? { requestId } : {}),
    ...(question ? { question } : {}),
  };
}

/** 构造默认交互门转发：仅 OneBot 渠道且适配器声明转发能力时生效 */
export function createChannelInteractionRelay(): ChannelInteractionRelay {
  return async (request, adapter) => {
    if (adapter.channelType !== 'onebot') {
      return false;
    }
    const capable = adapter as ChannelAdapter & ChannelInteractionRelayAdapter;
    if (typeof capable.relayApprovalInteraction !== 'function') {
      return false;
    }
    try {
      return await capable.relayApprovalInteraction(request);
    } catch {
      return false;
    }
  };
}

/** 自动拒绝交互门（延迟一 tick 由调用方负责） */
export async function rejectChannelInteraction(params: {
  record: Record<string, unknown>;
  type: ChannelInteractionEventType;
  yunaWinId: string;
  runChatRpcAction: ChannelTurnBridgeDeps['runChatRpcAction'];
}): Promise<void> {
  const { record, type, yunaWinId, runChatRpcAction } = params;
  if (type === 'tool_approval_request') {
    const approvalId = readText(record, 'approvalId');
    if (!approvalId) {
      return;
    }
    await runChatRpcAction(
      'agent:toolApprovalRespond',
      [{ approvalId, approved: false }],
      yunaWinId,
    ).catch(() => undefined);
    return;
  }
  if (type === 'user_input_request') {
    const requestId = readInteractionRequestId(record);
    if (!requestId) {
      return;
    }
    await runChatRpcAction(
      'agent:userInputRespond',
      [{ requestId, aborted: true }],
      yunaWinId,
    ).catch(() => undefined);
    return;
  }
  const requestId = readText(record, 'requestId');
  if (!requestId) {
    return;
  }
  await runChatRpcAction(
    'plan:toolQuestionRespond',
    [{ requestId, answerText: '', skipped: true }],
    yunaWinId,
  ).catch(() => undefined);
}
