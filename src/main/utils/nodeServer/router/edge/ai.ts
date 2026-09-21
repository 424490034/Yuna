import { NodeIPCServerUrl } from '../../consts/router';
import EdgeAIChatFunc from '../../server/edge/ai/chat';
import EdgeAIIntentFunc from '../../server/edge/ai/intent';
import EdgeAIBookmarkMetaFunc from '../../server/edge/ai/bookmarkMeta';
import EdgeAISkillsFunc from '../../server/edge/ai/skills';
import {
  listSessions,
  getSession,
  clearSession,
  clearAllSessions,
  createSession,
  renameSession,
  getSessionMeta,
} from '../../server/edge/ai/sessions';
import {
  handleEdgeStreamChat,
  handleEdgeAbort,
} from '../../server/edge/ai/streamChat';
import {
  handleEdgeStreamInspect,
  handleEdgeStreamAttach,
  type SerializableTopicSnapshot,
  type SerializableAttachResult,
} from '../../server/edge/ai/streamInspect';
import {
  handleDeleteMessage,
  handleEditMessage,
  handleClearTopic,
  handleCreateSibling,
  handleSetActiveBranch,
} from '../../server/edge/ai/messages';
import type { LogicFuncProps } from '../../router';
import type { BrowserWindow } from 'electron';

// info @deprecated 旧流式对话适配器，IpcChatTransport 已切换到 AIStreamOpen 统一入口
// info 流式对话适配器 - LogicFuncProps -> streamChat 业务函数
async function edgeStreamChatAdapter({
  requestBody,
  mainWindow,
}: LogicFuncProps<unknown, unknown>): Promise<{ data: { topicId: string } }> {
  const params = requestBody.body as {
    message: string;
    conversationId?: string;
    modelId?: string;
    [key: string]: unknown;
  };
  return handleEdgeStreamChat(
    params,
    (mainWindow as BrowserWindow).webContents,
  );
}

// info 中止流适配器
async function edgeAbortAdapter({
  requestBody,
}: LogicFuncProps<unknown, unknown>): Promise<{ data: { ok: boolean } }> {
  const params = requestBody.body as { topicId: string };
  return handleEdgeAbort(params.topicId);
}

// info TD6: 流诊断适配器 — 返回指定 topic 的只读快照
async function edgeStreamInspectAdapter({
  requestBody,
}: LogicFuncProps<unknown, unknown>): Promise<{
  data: { snapshot: SerializableTopicSnapshot | null };
}> {
  const params = requestBody.body as { topicId: string };
  return handleEdgeStreamInspect(params.topicId);
}

// info TD6: 流跨窗口重连适配器 — 新窗口附加到活跃流
async function edgeStreamAttachAdapter({
  requestBody,
  mainWindow,
}: LogicFuncProps<unknown, unknown>): Promise<{
  data: { result: SerializableAttachResult };
}> {
  const params = requestBody.body as { topicId: string };
  return handleEdgeStreamAttach(
    params.topicId,
    (mainWindow as BrowserWindow).webContents,
  );
}

export default {
  [NodeIPCServerUrl.EdgeAIChat]: EdgeAIChatFunc,
  [NodeIPCServerUrl.EdgeAIChatStream]: edgeStreamChatAdapter,
  [NodeIPCServerUrl.EdgeAIChatAbort]: edgeAbortAdapter,
  // info TD6: 流诊断与跨窗口重连（与 chat/* 风格一致）
  [NodeIPCServerUrl.EdgeAIChatStreamInspect]: edgeStreamInspectAdapter,
  [NodeIPCServerUrl.EdgeAIChatStreamAttach]: edgeStreamAttachAdapter,
  [NodeIPCServerUrl.EdgeAIIntent]: EdgeAIIntentFunc,
  [NodeIPCServerUrl.EdgeAIBookmarkMeta]: EdgeAIBookmarkMetaFunc,
  [NodeIPCServerUrl.EdgeAISkills]: EdgeAISkillsFunc,
  [NodeIPCServerUrl.EdgeAISessionsList]: listSessions,
  [NodeIPCServerUrl.EdgeAISessionsGet]: getSession,
  [NodeIPCServerUrl.EdgeAISessionsClear]: clearSession,
  [NodeIPCServerUrl.EdgeAISessionsClearAll]: clearAllSessions,
  [NodeIPCServerUrl.EdgeAISessionsMeta]: getSessionMeta,
  [NodeIPCServerUrl.EdgeAISessionsCreate]: createSession,
  [NodeIPCServerUrl.EdgeAISessionsRename]: renameSession,
  [NodeIPCServerUrl.EdgeAIMessagesDelete]: handleDeleteMessage,
  [NodeIPCServerUrl.EdgeAIMessagesEdit]: handleEditMessage,
  [NodeIPCServerUrl.EdgeAIMessagesClear]: handleClearTopic,
  [NodeIPCServerUrl.EdgeAIMessagesCreateSibling]: handleCreateSibling,
  [NodeIPCServerUrl.EdgeAIMessagesSetActiveBranch]: handleSetActiveBranch,
};
