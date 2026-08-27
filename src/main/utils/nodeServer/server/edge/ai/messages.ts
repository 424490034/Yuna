// info Edge AI 消息 CRUD 操作处理器
// info 提供消息删除、编辑、清空话题的 API 支持
// info 直接操作 SQLite 持久化层（getSqliteBackend）

import type { LogicFuncProps } from '../../../router';
import { getSqliteBackend } from '../../../../aiRuntime/core/session';
import { getEdgeAiAgent } from '../../../../aiRuntime/agents/EdgeAiAgent';
import { getEdgePlaywrightService } from '../../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire';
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
  // info 对齐 VS Code onDidDisposeSession：话题清空即回收浏览器 Playwright 会话（失败不阻塞清空）
  await getEdgePlaywrightService()
    .disposeSession(topicId)
    .catch(() => undefined);
  aiLogger.info(
    `[edge/AI/messages/clear] 已清空话题: ${topicId}`,
  );
  return { data: { success: true } };
}

// ─── 创建兄弟分支消息 ───

export interface EdgeCreateSiblingRequest {
  // info 源消息 ID
  id: string;
  // info 新消息文本内容（可选，不传则继承源消息内容）
  content?: string;
  // info 新消息 parts（可选，不传则继承源消息 parts）
  parts?: Array<{ id: string; type: string; [key: string]: unknown }>;
}

export interface EdgeCreateSiblingResponse {
  message: {
    id: string;
    topicId: string;
    parentId?: string;
    siblingsGroupId?: string;
    role: 'user' | 'assistant' | 'system' | 'tool';
    content: string;
    status: string;
    createdAt: number;
  };
  siblingsGroup: Array<{
    id: string;
    topicId: string;
    parentId?: string;
    siblingsGroupId?: string;
    role: 'user' | 'assistant' | 'system' | 'tool';
    content: string;
    status: string;
    createdAt: number;
  }>;
}

export async function handleCreateSibling(
  requestData: LogicFuncProps<
    EdgeCreateSiblingResponse,
    EdgeCreateSiblingRequest
  >,
): Promise<{ data: EdgeCreateSiblingResponse }> {
  const {
    requestBody: { body },
  } = requestData;
  const { id, content, parts } = body;

  if (!id) {
    return {
      data: {
        message: null as unknown as EdgeCreateSiblingResponse['message'],
        siblingsGroup: [],
      },
    };
  }

  const backend = getSqliteBackend();

  // info 提取文本内容（与 handleEditMessage 一致的处理方式）
  let mergedContent = content;
  if (!mergedContent && parts) {
    const textParts = parts.filter((p: { type: string }) => p.type === 'text');
    mergedContent = textParts.map((p: { text?: unknown }) => String(p.text ?? '')).join('\n');
  }

  const newMessage = await backend.createSibling(id, {
    content: mergedContent,
    parts: parts as never,
  });

  let siblingsGroup: Array<unknown> = [];
  if (newMessage.siblingsGroupId) {
    siblingsGroup = await backend.listMessagesBySiblingsGroupId(
      newMessage.siblingsGroupId,
    );
  }

  aiLogger.info(
    `[edge/AI/messages/createSibling] 已创建兄弟分支消息: sourceId=${id}, newId=${newMessage.id}, siblingsGroupId=${newMessage.siblingsGroupId}`,
  );

  return {
    data: {
      message: newMessage as EdgeCreateSiblingResponse['message'],
      siblingsGroup: siblingsGroup as EdgeCreateSiblingResponse['siblingsGroup'],
    },
  };
}

// ─── 设置活跃分支 ───

export interface EdgeSetActiveBranchRequest {
  topicId: string;
  nodeId: string;
}

export interface EdgeSetActiveBranchResponse {
  activePath: Array<{
    id: string;
    topicId: string;
    parentId?: string;
    siblingsGroupId?: string;
    role: string;
    content: string;
    status: string;
    createdAt: number;
  }>;
  activeNodeId: string;
}

export async function handleSetActiveBranch(
  requestData: LogicFuncProps<
    EdgeSetActiveBranchResponse,
    EdgeSetActiveBranchRequest
  >,
): Promise<{ data: EdgeSetActiveBranchResponse }> {
  const {
    requestBody: { body },
  } = requestData;
  const { topicId, nodeId } = body;

  if (!topicId || !nodeId) {
    return {
      data: {
        activePath: [],
        activeNodeId: '',
      },
    };
  }

  const backend = getSqliteBackend();
  const activePath = await backend.setActiveBranch(topicId, nodeId);

  aiLogger.info(
    `[edge/AI/messages/setActiveBranch] 已切换分支: topicId=${topicId}, nodeId=${nodeId}, pathLength=${activePath.length}`,
  );

  return {
    data: {
      activePath: activePath as EdgeSetActiveBranchResponse['activePath'],
      activeNodeId: nodeId,
    },
  };
}