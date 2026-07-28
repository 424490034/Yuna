// info Edge AI 消息 CRUD 操作处理器
// info 提供消息删除、编辑、清空话题的 API 支持
// info 直接操作 SQLite 持久化层（getSqliteBackend）

import type { LogicFuncProps } from '../../../router';
import { getSqliteBackend } from '../../../../aiRuntime/core/session';
import { getEdgeAiAgent } from '../../../../aiRuntime/agents/EdgeAiAgent';
import { aiLogger } from '../../../../logger';

// ─── 删除消息 ───

export interface EdgeDeleteMessageRequest {
  messageId: string;
}

export interface EdgeDeleteMessageResponse {
  success: boolean;
}

export async function handleDeleteMessage(
  requestData: LogicFuncProps<
    EdgeDeleteMessageResponse,
    EdgeDeleteMessageRequest
  >,
): Promise<{ data: EdgeDeleteMessageResponse }> {
  const {
    requestBody: { body },
  } = requestData;
  const { messageId } = body;

  if (!messageId) {
    return { data: { success: false } };
  }

  const backend = getSqliteBackend();
  await backend.deleteMessage(messageId);
  aiLogger.info(`[edge/AI/messages/delete] 已删除消息: ${messageId}`);
  return { data: { success: true } };
}

// ─── 编辑消息 ───

export interface EdgeEditMessageRequest {
  messageId: string;
  // info 新的 parts 内容（YuanMessagePart[] 的 JSON 数组）
  parts: Array<{ id: string; type: string; [key: string]: unknown }>;
}

export interface EdgeEditMessageResponse {
  success: boolean;
}

export async function handleEditMessage(
  requestData: LogicFuncProps<
    EdgeEditMessageResponse,
    EdgeEditMessageRequest
  >,
): Promise<{ data: EdgeEditMessageResponse }> {
  const {
    requestBody: { body },
  } = requestData;
  const { messageId, parts } = body;

  if (!messageId || !parts) {
    return { data: { success: false } };
  }

  const backend = getSqliteBackend();

  // info 提取文本内容
  const textParts = parts.filter((p: { type: string }) => p.type === 'text');
  const content = textParts.map((p: { text?: unknown }) => String(p.text ?? '')).join('\n');

  await backend.updateMessage(messageId, {
    parts,
    content,
  });
  aiLogger.info(
    `[edge/AI/messages/edit] 已编辑消息: ${messageId}, parts.length=${parts.length}`,
  );
  return { data: { success: true } };
}

// ─── 清空话题消息 ───

export interface EdgeClearTopicRequest {
  topicId: string;
}

export interface EdgeClearTopicResponse {
  success: boolean;
}

export async function handleClearTopic(
  requestData: LogicFuncProps<
    EdgeClearTopicResponse,
    EdgeClearTopicRequest
  >,
): Promise<{ data: EdgeClearTopicResponse }> {
  const {
    requestBody: { body },
  } = requestData;
  const { topicId } = body;

  if (!topicId) {
    return { data: { success: false } };
  }

  const agent = getEdgeAiAgent();
  await agent.clearSession(topicId);
  aiLogger.info(
    `[edge/AI/messages/clear] 已清空话题: ${topicId}`,
  );
  return { data: { success: true } };
}