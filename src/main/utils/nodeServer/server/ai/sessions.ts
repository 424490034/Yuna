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
import { getAgentSessionRuntimeService } from '../../../aiRuntime/agentSession/AgentSessionRuntimeService';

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

// info 会话消息响应项（含完整 parts/id/metadata）
export interface AISessionMessageResponse {
  // info 消息 ID
  id: string;
  // info 角色
  role: string;
  // info 文本内容
  content: string;
  // info 结构化 parts（JSON 可序列化）
  parts?: unknown;
  // info 创建时间戳
  createdAt: number;
  // info 消息状态
  status: string;
  // info 父消息 ID（消息树分支构建）
  parentId?: string | null;
  // info 兄弟分组 ID（多模型并行/分支识别）
  siblingsGroupId?: string | null;
  // info 模型 ID（节点标签显示）
  modelId?: string | null;
  // info Token 用量
  tokenUsage?: unknown;
}

// info 获取会话详情（含完整消息历史）
export async function getSession(
  requestData: LogicFuncProps<
    { meta: SessionMeta | null; messages: AISessionMessageResponse[] | null },
    AISessionsRequestBody
  >,
) {
  const { featureType, conversationId } = requestData.requestBody.body;
  if (!conversationId) {
    return { data: { meta: null, messages: null } };
  }
  const agent = getAgent(featureType);
  const meta = await agent.getSessionMeta(conversationId);
  const messages = await agent.getSessionMessages(conversationId);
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
            id: m.id,
            role: m.role,
            content: m.content,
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

// info 获取会话的 traceId
// info 通过 AgentSessionRuntimeService 获取当前会话的容器级 traceId
export async function getSessionTraceId(
  requestData: LogicFuncProps<{ traceId: string | null }, { conversationId: string }>,
) {
  const { conversationId } = requestData.requestBody.body;
  if (!conversationId) {
    return { data: { traceId: null } };
  }
  // info 调用 ensureTraceId 获取已有 traceId（不会为不存在 entry 的会话创建新 traceId）
  const service = getAgentSessionRuntimeService();
  const traceId = service.ensureTraceId(conversationId);
  aiLogger.info(`[ai/sessions/getTraceId] conversationId=${conversationId}, traceId=${traceId}`);
  return { data: { traceId } };
}