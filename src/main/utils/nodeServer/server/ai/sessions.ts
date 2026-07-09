// info 通用 AI 会话管理 API — 通过 featureType 分发到对应的 FeatureAgent
// info 所有 Feature（Edge/Terminal/Desktop/Wallpaper）共用此 API，无需各自实现 sessions 端点

import type { LogicFuncProps } from '../../router';
import { getEdgeAiAgent } from '../../../aiRuntime/agents/EdgeAiAgent';
import { getTerminalAiAgent } from '../../../aiRuntime/agents/TerminalAiAgent';
import { getDesktopAiAgent } from '../../../aiRuntime/agents/DesktopAiAgent';
import { getWallpaperAiAgent } from '../../../aiRuntime/agents/WallpaperAiAgent';
import { getAppAiAgent } from '../../../aiRuntime/agents/AppAiAgent';
import type { FeatureAgent } from '../../../aiRuntime/agents/shared/featureAgent';
import type { SessionMeta } from '../../../aiRuntime/core/sessionManager';
import { aiLogger } from '../../../logger';

// info featureType → agent 获取函数映射
const AGENT_GETTERS: Record<string, () => FeatureAgent> = {
  edge: getEdgeAiAgent,
  terminal: getTerminalAiAgent,
  desktop: getDesktopAiAgent,
  wallpaper: getWallpaperAiAgent,
  app: getAppAiAgent,
};

// info 请求体
export interface AISessionsRequestBody {
  featureType: string;
  conversationId?: string;
  title?: string;
}

// info 会话列表响应
export interface AISessionsListResponse {
  sessions: SessionMeta[];
}

// info 获取对应 feature 的 agent
function getAgent(featureType: string): FeatureAgent {
  const getter = AGENT_GETTERS[featureType];
  if (!getter) {
    throw new Error(`未知的 featureType: ${featureType}`);
  }
  return getter();
}

// info 列出所有会话
export async function listSessions(
  requestData: LogicFuncProps<AISessionsListResponse, AISessionsRequestBody>,
) {
  const { featureType } = requestData.requestBody.body;
  const agent = getAgent(featureType);
  const sessions = await agent.listSessions();
  aiLogger.info(`[ai/sessions/list] featureType=${featureType}, count=${sessions.length}`);
  return { data: { sessions } };
}

// info 获取会话详情（含消息历史）
export async function getSession(
  requestData: LogicFuncProps<
    { meta: SessionMeta | null; messages: Array<{ role: string; content: string }> | null },
    AISessionsRequestBody
  >,
) {
  const { featureType, conversationId } = requestData.requestBody.body;
  if (!conversationId) {
    return { data: { meta: null, messages: null } };
  }
  const agent = getAgent(featureType);
  const meta = await agent.getSessionMeta(conversationId);
  const messages = await agent.getSession(conversationId);
  const messageCount = messages?.length ?? 0;
  const assistantCount = messages?.filter((m) => m.role === 'assistant').length ?? 0;
  aiLogger.info(
    `[ai/sessions/get] featureType=${featureType}, conversationId=${conversationId}, messages=${messageCount}, assistant=${assistantCount}`,
  );
  return {
    data: {
      meta,
      messages: messages
        ? messages.map((m) => ({
            role: m.role,
            content: typeof m.content === 'string' ? m.content : JSON.stringify(m.content),
          }))
        : null,
    },
  };
}

// info 新建会话
export async function createSession(
  requestData: LogicFuncProps<{ session: SessionMeta }, AISessionsRequestBody>,
) {
  const { featureType, title } = requestData.requestBody.body;
  const agent = getAgent(featureType);
  const session = await agent.createSession(title ?? '新会话');
  aiLogger.info(`[ai/sessions/create] featureType=${featureType}, id=${session.id}`);
  return { data: { session } };
}

// info 重命名会话
export async function renameSession(
  requestData: LogicFuncProps<{ success: boolean }, AISessionsRequestBody>,
) {
  const { featureType, conversationId, title } = requestData.requestBody.body;
  if (!conversationId || !title) {
    return { data: { success: false } };
  }
  const agent = getAgent(featureType);
  await agent.renameSession(conversationId, title);
  aiLogger.info(`[ai/sessions/rename] featureType=${featureType}, id=${conversationId}`);
  return { data: { success: true } };
}

// info 清除指定会话
export async function clearSession(
  requestData: LogicFuncProps<{ success: boolean }, AISessionsRequestBody>,
) {
  const { featureType, conversationId } = requestData.requestBody.body;
  if (!conversationId) {
    return { data: { success: false } };
  }
  const agent = getAgent(featureType);
  await agent.clearSession(conversationId);
  aiLogger.info(`[ai/sessions/clear] featureType=${featureType}, id=${conversationId}`);
  return { data: { success: true } };
}

// info 清除指定 featureType 的所有会话
export async function clearAllSessions(
  requestData: LogicFuncProps<{ success: boolean }, AISessionsRequestBody>,
) {
  const { featureType } = requestData.requestBody.body;
  const agent = getAgent(featureType);
  await agent.clearAllSessions();
  aiLogger.info(`[ai/sessions/clearAll] featureType=${featureType}`);
  return { data: { success: true } };
}