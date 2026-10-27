// info 通用 AI 会话管理 API — 通过 featureType 隔离各 Feature 的会话数据
// info 直接读写 AI 运行时会话底座，不依赖旧域 FeatureAgent 聊天装配层

import type { LogicFuncProps } from '../../router';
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
import { getAgentSessionRuntimeService } from '../../../aiRuntime/agentSession/AgentSessionRuntimeService';

// info 受支持的 featureType 集合（与既有 Agent 分发范围一致）
const SUPPORTED_FEATURE_TYPES = new Set([
  'edge',
  'terminal',
  'desktop',
  'wallpaper',
  'app',
]);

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

// info 创建指定 feature 的会话管理器（同一 SQLite 后端，按 featureType 隔离）
function createSessionManager(featureType: string): SessionManager {
  if (!SUPPORTED_FEATURE_TYPES.has(featureType)) {
    throw new Error(`未知的 featureType: ${featureType}`);
  }
  return new SessionManager(undefined, getSqliteBackend(), featureType);
}

// info 新建会话（沿用既有 Topic 创建参数与返回结构）
async function createFeatureSession(
  featureType: string,
  title?: string,
): Promise<SessionMeta> {
  const now = Date.now();
  const topic = await getSqliteBackend().createTopic({
    assistantId: 'default',
    featureType,
    title: title || undefined,
    status: 'active',
    permissions: {
      canView: true,
      canEdit: true,
      canDelete: true,
      canExport: false,
    },
    orderKey: String(now),
  });
  return {
    id: topic.id,
    title: topic.title ?? '',
    createdAt: topic.createdAt,
    lastActiveAt: topic.updatedAt,
    messageCount: 0,
    isNameManuallyEdited: topic.isNameManuallyEdited ?? false,
  };
}

// info 列出所有会话
export async function listSessions(
  requestData: LogicFuncProps<AISessionsListResponse, AISessionsRequestBody>,
) {
  const { featureType } = requestData.requestBody.body;
  const sessions = await createSessionManager(featureType).listSessions();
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
  const manager = createSessionManager(featureType);
  const meta = await manager.getSessionMeta(conversationId);
  const stored = await manager.getActiveBranchMessagesFull(conversationId);
  const messages = stored.length > 0 ? stored : null;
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
  // info 先校验 featureType，保持未知类型直接报错的既有语义
  createSessionManager(featureType);
  // info 无标题时沿用既有默认标题「新会话」
  const session = await createFeatureSession(featureType, title ?? '新会话');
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
  await createSessionManager(featureType).renameSession(conversationId, title);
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
  await createSessionManager(featureType).clearSession(conversationId);
  // info 清理自动命名记录与工具审批缓存（与既有 Agent 清理语义一致）
  clearNamingRecord(conversationId);
  clearApprovedTools(conversationId);
  aiLogger.info(`[ai/sessions/clear] featureType=${featureType}, id=${conversationId}`);
  return { data: { success: true } };
}

// info 清除指定 featureType 的所有会话
export async function clearAllSessions(
  requestData: LogicFuncProps<{ success: boolean }, AISessionsRequestBody>,
) {
  const { featureType } = requestData.requestBody.body;
  await createSessionManager(featureType).clearAll();
  // info 清理全部命名记录与审批缓存（与既有 Agent 清理语义一致）
  clearAllNamingRecords();
  clearAllApprovedTools();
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
