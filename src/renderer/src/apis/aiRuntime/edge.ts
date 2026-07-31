import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import { getServePort } from '../../../setupAxios';
import type {
  EdgeChatRequest,
  EdgeChatResponse,
} from '../../../../main/utils/nodeServer/server/edge/ai/chat';
import type {
  EdgeIntentRequest,
  EdgeIntentResponse,
} from '../../../../main/utils/nodeServer/server/edge/ai/intent';
import type {
  BookmarkMetaRequest,
  BookmarkMetaResponse,
} from '../../../../main/utils/nodeServer/server/edge/ai/bookmarkMeta';
import type {
  EdgeSessionsListResponse,
  EdgeSessionRequest,
  EdgeSessionResponse,
} from '../../../../main/utils/nodeServer/server/edge/ai/sessions';
import type {
  EdgeCreateSiblingRequest,
  EdgeCreateSiblingResponse,
  EdgeSetActiveBranchRequest,
  EdgeSetActiveBranchResponse,
} from '../../../../main/utils/nodeServer/server/edge/ai/messages';
import { useCallback } from 'react';
import type { AiChatSseEvent } from '../../components/ai/shared/hooks/useAiChat';

// info AI 接口统一超时时间（3 分钟）
const AI_TIMEOUT = 1800000;

// info Edge AI 非流式对话（兼容旧接口）
export const useEdgeAIChat = () => {
  const [data, fetch] = useRequest<{ data: EdgeChatResponse }, EdgeChatRequest>(
    {
      url: NodeIPCServerUrl.EdgeAIChat,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: true },
  );

  const chat = useCallback(
    async (params: EdgeChatRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, chat };
};

// ─── SSE 流式（对齐终端）───

// info 解析 SSE 数据行
function parseSseChunk(chunk: string): AiChatSseEvent[] {
  const events: AiChatSseEvent[] = [];
  const lines = chunk.split('\n');
  for (const line of lines) {
    if (line.startsWith('data: ')) {
      try {
        events.push(JSON.parse(line.slice(6)) as AiChatSseEvent);
      } catch { /* ignore */ }
    }
  }
  return events;
}

// info Edge AI SSE 流式对话（对齐终端 fetchTerminalAiStream）
export async function fetchEdgeAiStream(
  params: Record<string, unknown>,
  signal: AbortSignal,
  onEvent: (event: AiChatSseEvent) => void,
): Promise<void> {
  const port = getServePort();
  const response = await fetch(
    `http://localhost:${port}/api${NodeIPCServerUrl.EdgeAIChat}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, stream: true }),
      signal,
    },
  );

  if (!response.ok) {
    throw new Error(`Edge AI 请求失败: ${response.status}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('无法读取响应流');

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    let reading = true;
    while (reading) {
      const { done, value } = await reader.read();
      if (done) { reading = false; continue; }
      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';
      for (const part of parts) {
        if (part.trim()) {
          for (const event of parseSseChunk(part)) {
            onEvent(event);
          }
        }
      }
    }
    if (buffer.trim()) {
      for (const event of parseSseChunk(buffer)) {
        onEvent(event);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// info Edge AI 意图识别
export const useEdgeAIIntent = () => {
  const [data, fetch] = useRequest<
    { data: EdgeIntentResponse },
    EdgeIntentRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAIIntent,
      method: 'post',
    },
    { manual: true },
  );

  const recognizeIntent = useCallback(
    async (params: EdgeIntentRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, recognizeIntent };
};

// info Edge AI 书签元数据
export const useEdgeAIBookmarkMeta = () => {
  const [data, fetch] = useRequest<
    { data: BookmarkMetaResponse },
    BookmarkMetaRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAIBookmarkMeta,
      method: 'post',
    },
    { manual: true },
  );

  const generateMeta = useCallback(
    async (params: BookmarkMetaRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, generateMeta };
};

// info Edge AI Skills 列表
export const useEdgeAISkills = () =>
  useRequest<{
    data: {
      skills: Array<{
        slug: string;
        name: string;
        description: string;
        enabled: boolean;
      }>;
    };
  }>(
    {
      url: NodeIPCServerUrl.EdgeAISkills,
      method: 'post',
    },
    { manual: false },
  );

// info Edge AI 会话列表
export const useEdgeAISessions = () =>
  useRequest<{ data: EdgeSessionsListResponse }>(
    {
      url: NodeIPCServerUrl.EdgeAISessionsList,
      method: 'post',
    },
    { manual: false },
  );

// info Edge AI 会话详情
export const useEdgeAISession = () => {
  const [data, fetch] = useRequest<
    { data: EdgeSessionResponse },
    EdgeSessionRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAISessionsGet,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: true },
  );

  const getSession = useCallback(
    async (conversationId: string) => {
      return fetch({ data: { conversationId } });
    },
    [fetch],
  );

  return { data, getSession };
};

// info Edge AI 清除会话
export const useEdgeAIClearSession = () => {
  const [data, fetch] = useRequest<
    { data: { success: boolean } },
    EdgeSessionRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAISessionsClear,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: true },
  );

  const clearSession = useCallback(
    async (conversationId: string) => {
      return fetch({ data: { conversationId } });
    },
    [fetch],
  );

  return { data, clearSession };
};

// info Edge AI 新建会话
export const useEdgeAICreateSession = () => {
  const [data, fetch] = useRequest<
    { data: { session: { id: string; title: string } } },
    { title?: string }
  >(
    {
      url: NodeIPCServerUrl.EdgeAISessionsCreate,
      method: 'post',
    },
    { manual: true },
  );

  const createSession = useCallback(
    async (title?: string) => fetch({ data: { title } }),
    [fetch],
  );

  return { data, createSession };
};

// info Edge AI 重命名会话
export const useEdgeAIRenameSession = () => {
  const [data, fetch] = useRequest<
    { data: { success: boolean } },
    { conversationId: string; title: string }
  >(
    {
      url: NodeIPCServerUrl.EdgeAISessionsRename,
      method: 'post',
    },
    { manual: true },
  );

  const renameSession = useCallback(
    async (conversationId: string, title: string) => fetch({ data: { conversationId, title } }),
    [fetch],
  );

  return { data, renameSession };
};

// info Edge AI 创建兄弟分支消息（regenerate / resend 时使用）
export const useEdgeAIMessagesCreateSibling = () => {
  const [data, fetch] = useRequest<
    { data: EdgeCreateSiblingResponse },
    EdgeCreateSiblingRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAIMessagesCreateSibling,
      method: 'post',
    },
    { manual: true },
  );

  const createSibling = useCallback(
    async (params: EdgeCreateSiblingRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, createSibling };
};

// info Edge AI 设置活跃分支（切换分支时使用）
export const useEdgeAIMessagesSetActiveBranch = () => {
  const [data, fetch] = useRequest<
    { data: EdgeSetActiveBranchResponse },
    EdgeSetActiveBranchRequest
  >(
    {
      url: NodeIPCServerUrl.EdgeAIMessagesSetActiveBranch,
      method: 'post',
    },
    { manual: true },
  );

  const setActiveBranch = useCallback(
    async (params: EdgeSetActiveBranchRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, setActiveBranch };
};
