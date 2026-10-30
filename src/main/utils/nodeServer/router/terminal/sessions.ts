// info 终端 AI Skills 和 Sessions API 路由处理
// info 直接读写 AI 运行时会话底座，不依赖旧域 TerminalAiAgent 聊天装配层

import type { ModelMessage } from 'ai';
import type { LogicFuncProps } from '..';
import { prepareRuntime } from '../../../aiRuntime/core/prepareRuntime';
import type { OpenClawSkill } from '../../../aiRuntime/core/types';
import { SessionManager } from '../../../aiRuntime/core/sessionManager';
import type { SessionMeta } from '../../../aiRuntime/core/sessionManager';
import { getSqliteBackend } from '../../../aiRuntime/core/session';
import {
  clearApprovedTools,
  clearAllApprovedTools,
} from '../../../aiRuntime/core/toolAdapter';
import {
  clearNamingRecord,
  clearAllNamingRecords,
} from '../../../aiRuntime/core/sessionNamingService';
import { aiLogger } from '../../../logger';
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

// info 终端会话存储（与既有终端 Agent 相同的 SQLite 后端 + featureType 隔离）
function createTerminalSessionManager(): SessionManager {
  return new SessionManager(undefined, getSqliteBackend(), 'terminal');
}

// info 加载终端可用 Skills（沿用默认 Agent 的全量 Skills 语义）
async function loadTerminalSkills(): Promise<OpenClawSkill[]> {
  try {
    const { allSkills } = await prepareRuntime();
    return allSkills;
  } catch (err) {
    aiLogger.warn(
      `[TerminalAiAgent] getAvailableSkills 加载失败: ${String(err)}`,
    );
    return [];
  }
}

// info 获取可用 Skills 列表
async function handleGetSkills(
  _requestData: LogicFuncProps<SkillsResponse, unknown>,
): Promise<{ data: SkillsResponse }> {
  const skills = await loadTerminalSkills();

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
  const sessions = await createTerminalSessionManager().listSessions();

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
  const messages = await createTerminalSessionManager().getMessages(
    body.conversationId,
  );

  return {
    data: {
      messages: messages.length > 0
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
  const conversationId = body.conversationId;
  await createTerminalSessionManager().clearSession(conversationId);
  // info 清理自动命名记录与工具审批缓存（与既有 Agent 清理语义一致）
  clearNamingRecord(conversationId);
  clearApprovedTools(conversationId);

  return { data: { ok: true } };
}

// info 清除所有会话
async function handleClearAllSessions(
  _requestData: LogicFuncProps<{ ok: boolean }, unknown>,
): Promise<{ data: { ok: boolean } }> {
  await createTerminalSessionManager().clearAll();
  // info 清理全部命名记录与审批缓存（与既有 Agent 清理语义一致）
  clearAllNamingRecords();
  clearAllApprovedTools();

  return { data: { ok: true } };
}

export default {
  [NodeIPCServerUrl.TerminalAISkills]: handleGetSkills,
  [NodeIPCServerUrl.TerminalAISessionsList]: handleListSessions,
  [NodeIPCServerUrl.TerminalAISessionsGet]: handleGetSession,
  [NodeIPCServerUrl.TerminalAISessionsClear]: handleClearSession,
  [NodeIPCServerUrl.TerminalAISessionsClearAll]: handleClearAllSessions,
};
