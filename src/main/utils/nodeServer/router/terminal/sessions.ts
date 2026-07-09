// info 终端 AI Skills 和 Sessions API 路由处理
import type { ModelMessage } from 'ai';
import type { LogicFuncProps } from '..';
import { getTerminalAiAgent } from '../../../aiRuntime/agents/TerminalAiAgent';
import type { OpenClawSkill } from '../../../aiRuntime/core/types';
import type { SessionMeta } from '../../../aiRuntime/core/sessionManager';
import { NodeIPCServerUrl } from '../../consts/router';

// info Skills 列表响应
interface SkillsResponse {
  skills: Array<{
    slug: string;
    name: string;
    description: string;
    enabled: boolean;
    source: string;
  }>;
}

// info 会话列表响应
interface SessionsListResponse {
  sessions: Array<{
    conversationId: string;
    messageCount: number;
    lastActivity: number;
    title: string;
  }>;
}

// info 获取会话响应
interface SessionGetResponse {
  messages: Array<{
    role: 'user' | 'assistant';
    content: string;
  }> | null;
}

// info 获取可用 Skills 列表
async function handleGetSkills(
  _requestData: LogicFuncProps<SkillsResponse, unknown>,
): Promise<{ data: SkillsResponse }> {
  const agent = getTerminalAiAgent();
  const skills = await agent.getAvailableSkills();

  return {
    data: {
      skills: skills.map((s: OpenClawSkill) => ({
        slug: s.slug,
        name: s.name,
        description: s.description,
        enabled: s.enabled,
        source: s.source,
      })),
    },
  };
}

// info 列出所有会话
async function handleListSessions(
  _requestData: LogicFuncProps<SessionsListResponse, unknown>,
): Promise<{ data: SessionsListResponse }> {
  const agent = getTerminalAiAgent();
  const sessions = await agent.listSessions();

  return {
    data: {
      sessions: sessions.map((s: SessionMeta) => ({
        conversationId: s.id,
        messageCount: s.messageCount,
        lastActivity: s.lastActiveAt,
        title: s.title,
      })),
    },
  };
}

// info 获取指定会话消息
interface SessionGetRequest {
  conversationId: string;
}

async function handleGetSession(
  requestData: LogicFuncProps<SessionGetResponse, SessionGetRequest>,
): Promise<{ data: SessionGetResponse }> {
  const { requestBody: { body } } = requestData;
  const agent = getTerminalAiAgent();
  const messages = await agent.getSession(body.conversationId);

  return {
    data: {
      messages: messages
        ? messages.map((m: ModelMessage) => ({
            role: m.role as 'user' | 'assistant',
            content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
          }))
        : null,
    },
  };
}

// info 清除指定会话
interface SessionClearRequest {
  conversationId: string;
}

async function handleClearSession(
  requestData: LogicFuncProps<{ ok: boolean }, SessionClearRequest>,
): Promise<{ data: { ok: boolean } }> {
  const { requestBody: { body } } = requestData;
  const agent = getTerminalAiAgent();
  await agent.clearSession(body.conversationId);

  return { data: { ok: true } };
}

// info 清除所有会话
async function handleClearAllSessions(
  _requestData: LogicFuncProps<{ ok: boolean }, unknown>,
): Promise<{ data: { ok: boolean } }> {
  const agent = getTerminalAiAgent();
  await agent.clearAllSessions();

  return { data: { ok: true } };
}

export default {
  [NodeIPCServerUrl.TerminalAISkills]: handleGetSkills,
  [NodeIPCServerUrl.TerminalAISessionsList]: handleListSessions,
  [NodeIPCServerUrl.TerminalAISessionsGet]: handleGetSession,
  [NodeIPCServerUrl.TerminalAISessionsClear]: handleClearSession,
  [NodeIPCServerUrl.TerminalAISessionsClearAll]: handleClearAllSessions,
};
