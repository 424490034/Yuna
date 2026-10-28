import type { LogicFuncProps } from '../../../router';
import { getEdgeAiAgent } from '../../../../aiRuntime/agents/EdgeAiAgent';
import { getEdgePlaywrightService } from '../../../../aiRuntime/agents/edge/edgePlaywright/edgePlaywrightWire';
import type { SessionMeta } from '../../../../aiRuntime/core/sessionManager';
import { aiLogger } from '../../../../logger';
import { getSqliteBackend } from '../../../../aiRuntime/core/session';
import type { PersistentMessage } from '../../../../aiRuntime/core/session/types';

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
  // info 主题 ID（useTopicMessages 分页加载时使用 topicId 字段）
  topicId?: string;
}

// info 后端分支消息类型
interface BranchMessage {
  // info 原始消息
  message: PersistentMessage;
  // info 兄弟分组消息（同一 siblingsGroupId 下的所有消息）
  siblingsGroup?: PersistentMessage[];
}

// info 分支消息列表响应
interface BranchMessagesResponse {
  // info 分支消息列表
  messages: BranchMessage[];
  // info 当前活跃分支的最后一个消息 ID
  activeNodeId: string | null;
  // info 消息总数
  total: number;
}

// info 会话查询响应
export interface EdgeSessionResponse {
  // info 会话元数据
  meta: SessionMeta | null;
  // info 消息列表（BranchMessage[] 格式，含分支分组信息）
  messages: BranchMessagesResponse | null;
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

// info 获取指定会话详情（含消息历史，BranchMessage[] 格式）
export async function getSession(requestData: EdgeSessionProps) {
  const {
    requestBody: { body },
  } = requestData;

  const agent = getEdgeAiAgent();

  const meta = await agent.getSessionMeta(body.conversationId);
  // info 使用 getSessionMessages 获取完整 PersistentMessage（含 parts/id/parentId/metadata）
  const messages = await agent.getSessionMessages(body.conversationId);

  if (!messages) {
    return {
      data: {
        meta,
        messages: null,
      },
    };
  }

  // info 转换为 BranchMessage[] 格式，按 siblingsGroupId 分组
  const branchMessages: BranchMessage[] = await Promise.all(
    messages.map(async (msg) => {
      let siblingsGroup: PersistentMessage[] | undefined;
      if (msg.siblingsGroupId && msg.siblingsGroupId !== '0') {
        siblingsGroup =
          await getSqliteBackend().listMessagesBySiblingsGroupId(
            msg.siblingsGroupId,
          );
      }
      return {
        message: msg,
        siblingsGroup:
          siblingsGroup && siblingsGroup.length > 0
            ? siblingsGroup
            : undefined,
      };
    }),
  );

  // info 计算 activeNodeId：取最后一个活跃分支的消息 ID
  const activeMessages = messages.filter((m) => m.isActiveBranch);
  const activeNodeId =
    activeMessages.length > 0
      ? activeMessages[activeMessages.length - 1].id
      : null;

  return {
    data: {
      meta,
      messages: {
        messages: branchMessages,
        activeNodeId,
        total: messages.length,
      },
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
  // info 会话删除即回收浏览器 Playwright 会话（失败不阻塞删除）
  await getEdgePlaywrightService()
    .disposeSession(body.conversationId)
    .catch(() => undefined);
  aiLogger.info(`[edge/AI/sessions/clear] 已清除会话: ${body.conversationId}`);
  return { data: { success: true } };
}

// info 清除所有会话
export async function clearAllSessions(
  _requestData: LogicFuncProps<{ success: boolean }, Record<string, never>>,
) {
  const agent = getEdgeAiAgent();
  await agent.clearAllSessions();
  // info 同步回收全部浏览器会话
  getEdgePlaywrightService().disposeAllSessions();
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
