import type { LogicFuncProps } from '../../../router';
import { getEdgeAiAgent } from '../../../../aiRuntime/agents/EdgeAiAgent';
import type { SessionMeta } from '../../../../aiRuntime/core/sessionManager';
import { aiLogger } from '../../../../logger';

// info 会话列表请求
export type EdgeSessionsListRequest = Record<string, never>;

// info 会话列表响应
export interface EdgeSessionsListResponse {
  // info 会话元数据列表
  sessions: SessionMeta[];
}

// info 会话请求
export interface EdgeSessionRequest {
  // info 会话 ID
  conversationId: string;
}

// info 会话查询响应
export interface EdgeSessionResponse {
  // info 会话元数据
  meta: SessionMeta | null;
  // info 消息列表（含完整 parts/id/metadata）
  messages: Array<{
    id: string;
    role: string;
    content: string;
    parts?: unknown;
    createdAt: number;
    status: string;
    parentId?: string | null;
    siblingsGroupId?: string | null;
    modelId?: string | null;
    tokenUsage?: unknown;
  }> | null;
}

type EdgeSessionsListProps = LogicFuncProps<
  EdgeSessionsListResponse,
  EdgeSessionsListRequest
>;
type EdgeSessionProps = LogicFuncProps<EdgeSessionResponse, EdgeSessionRequest>;
type EdgeSessionClearProps = LogicFuncProps<
  { success: boolean },
  EdgeSessionRequest
>;

// info 列出所有 Edge AI 会话
export async function listSessions(_requestData: EdgeSessionsListProps) {
  const agent = getEdgeAiAgent();
  const sessions = await agent.listSessions();
  aiLogger.info(`[edge/AI/sessions/list] 会话列表: count=${sessions.length}`);
  return { data: { sessions } };
}

// info 获取指定会话详情（含消息历史）
export async function getSession(requestData: EdgeSessionProps) {
  const {
    requestBody: { body },
  } = requestData;
  const agent = getEdgeAiAgent();

  const meta = await agent.getSessionMeta(body.conversationId);
  // info 使用 getSessionMessages 获取完整 PersistentMessage（含 parts/id/parentId/metadata）
  const messages = await agent.getSessionMessages(body.conversationId);

  return {
    data: {
      meta,
      messages: messages
        ? messages.map((m) => ({
            id: m.id,
            role: m.role,
            content:
              typeof m.content === 'string'
                ? m.content
                : JSON.stringify(m.content),
            parts: m.parts,
            createdAt: m.createdAt,
            status: m.status,
            parentId: m.parentId ?? null,
            siblingsGroupId: m.siblingsGroupId ?? null,
            modelId: m.modelId ?? null,
            tokenUsage: m.tokenUsage,
          }))
        : null,
    },
  };
}

// info 清除指定会话
export async function clearSession(requestData: EdgeSessionClearProps) {
  const {
    requestBody: { body },
  } = requestData;
  const agent = getEdgeAiAgent();
  await agent.clearSession(body.conversationId);
  aiLogger.info(`[edge/AI/sessions/clear] 已清除会话: ${body.conversationId}`);
  return { data: { success: true } };
}

// info 清除所有会话
export async function clearAllSessions(
  _requestData: LogicFuncProps<{ success: boolean }, Record<string, never>>,
) {
  const agent = getEdgeAiAgent();
  await agent.clearAllSessions();
  aiLogger.info('[edge/AI/sessions/clearAll] 已清除所有会话');
  return { data: { success: true } };
}

// info 新建会话
export async function createSession(
  requestData: LogicFuncProps<{ session: SessionMeta }, { title?: string }>,
) {
  const {
    requestBody: { body },
  } = requestData;
  const agent = getEdgeAiAgent();
  const session = await agent.createSession(body.title ?? '新会话');
  aiLogger.info(`[edge/AI/sessions/create] 新建会话: id=${session.id}, title=${session.title}`);
  return { data: { session } };
}

// info 重命名会话（手动命名，锁定自动命名）
export async function renameSession(
  requestData: LogicFuncProps<{ success: boolean }, { conversationId: string; title: string }>,
) {
  const {
    requestBody: { body },
  } = requestData;
  const agent = getEdgeAiAgent();
  await agent.renameSession(body.conversationId, body.title);
  aiLogger.info(`[edge/AI/sessions/rename] 重命名会话: id=${body.conversationId}, title=${body.title}`);
  return { data: { success: true } };
}

// info 获取会话元数据
export async function getSessionMeta(requestData: EdgeSessionProps) {
  const {
    requestBody: { body },
  } = requestData;
  const agent = getEdgeAiAgent();

  const sessions = await agent.listSessions();
  const meta = sessions.find((s) => s.id === body.conversationId) ?? null;

  return { data: { meta } };
}
