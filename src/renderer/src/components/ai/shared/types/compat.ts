// info 兼容映射 — ChatMessage ↔ YuanUIMessage 双向转换 + PersistentMessage → YuanUIMessage

import type { ChatMessage, ToolCallRecord } from '../types';
import type { YuanUIMessage, MessageStatus } from './message';
import type { TextPart, ReasoningPart, ToolCallPart, YuanMessagePart } from './parts';

// info PersistentMessage 响应结构（来自 sessions.ts getSession API）
// info 与主进程 PersistentMessagePart 结构兼容，但为避免跨进程 import 在此本地声明
interface PersistentMessageResponse {
  // info 消息 ID
  id: string;
  // info 角色
  role: string;
  // info 文本内容
  content: string;
  // info 结构化 parts（与 YuanMessagePart 结构兼容）
  parts?: YuanMessagePart[];
  // info 创建时间戳
  createdAt: number;
  // info 消息状态（complete/error/aborted/pending）
  status: string;
  // info 父消息 ID（用于消息树分支构建）
  parentId?: string | null;
  // info 兄弟分组 ID（用于多模型并行/分支识别）
  siblingsGroupId?: string | null;
  // info 是否为活跃分支（用于分支树高亮标识）
  isActiveBranch?: boolean;
  // info 模型 ID（用于节点标签显示）
  modelId?: string | null;
  // info Token 用量
  tokenUsage?: {
    inputTokens: number;
    outputTokens: number;
    cachedTokens: number;
    reasoningTokens: number;
    totalTokens: number;
  };
}

// info 将 PersistentMessage 状态映射到 YuanUIMessage 状态
function mapStatus(status: string): MessageStatus {
  switch (status) {
    case 'complete':
      return 'success';
    case 'error':
      return 'error';
    case 'aborted':
      return 'paused';
    case 'pending':
      return 'pending';
    default:
      return 'success';
  }
}

// info PersistentMessage → YuanUIMessage（主进程历史消息 → 前端统一消息抽象）
// info 保留数据库真实 ID、结构化 parts、createdAt、status、tokenUsage
// info 无 parts 时从 content 生成单一 TextPart（向后兼容旧消息）
export function persistentMessageToYuanUIMessage(
  msg: PersistentMessageResponse,
): YuanUIMessage {
  // info 构建 parts：优先使用数据库中的结构化 parts，无则从 content 生成
  let parts: YuanMessagePart[];

  if (msg.parts && msg.parts.length > 0) {
    // info 数据库已有结构化 parts，直接使用（补全 BasePart 必填字段）
    parts = msg.parts.map((p, i) => ({
      ...p,
      id: p.id ?? `${msg.id}-part-${i}`,
      timestamp: p.timestamp ?? msg.createdAt,
    }));
  } else {
    // info 旧格式消息无 parts，从 content 生成单一 TextPart
    parts = [
      {
        id: `${msg.id}-text`,
        type: 'text' as const,
        timestamp: msg.createdAt,
        text: msg.content,
      },
    ];
  }

  // info 映射角色（tool/system 降级为 assistant 以兼容前端展示）
  const role = msg.role === 'user' ? 'user' : 'assistant';

  return {
    id: msg.id,
    role,
    content: msg.content,
    parts,
    metadata: {
      status: mapStatus(msg.status),
      createdAt: String(msg.createdAt),
      updatedAt: String(msg.createdAt),
      parentId: msg.parentId ?? null,
      siblingsGroupId: msg.siblingsGroupId ? Number(msg.siblingsGroupId) : undefined,
      isActiveBranch: msg.isActiveBranch ?? true,
      modelId: msg.modelId ?? undefined,
      totalTokens: msg.tokenUsage?.totalTokens,
      promptTokens: msg.tokenUsage?.inputTokens,
      completionTokens: msg.tokenUsage?.outputTokens,
    },
    createdAt: msg.createdAt,
    updatedAt: msg.createdAt,
  };
}

// info 旧 ChatMessage → 新 YuanUIMessage（渐进迁移正向映射）
export function toYuanUIMessage(old: ChatMessage): YuanUIMessage {
  // info 收集 parts
  const parts: Array<TextPart | ReasoningPart | ToolCallPart> = [];

  // info thinking → ReasoningPart
  if (old.thinking) {
    parts.push({
      type: 'reasoning',
      id: `${old.id}-reasoning`,
      timestamp: old.timestamp,
      text: old.thinking,
    });
  }

  // info toolCalls → ToolCallPart[]
  if (old.toolCalls && old.toolCalls.length > 0) {
    for (let i = 0; i < old.toolCalls.length; i++) {
      const tc = old.toolCalls[i];
      const toolPartId = `${old.id}-tool-${i}`;
      parts.push({
        type: 'tool-call',
        id: toolPartId,
        timestamp: old.timestamp,
        toolCallId: toolPartId,
        toolName: tc.toolName,
        args: tc.args,
      });
    }
  }

  // info content → TextPart
  parts.push({
    type: 'text',
    id: `${old.id}-text`,
    timestamp: old.timestamp,
    text: old.content,
  });

  return {
    id: old.id,
    role: old.role,
    content: old.content,
    parts,
    metadata: {
      status: 'success',
    },
    createdAt: old.timestamp,
    updatedAt: old.timestamp,
  };
}

// info 新 YuanUIMessage → 旧 ChatMessage（降级映射，part-first → content 字符串）
export function fromYuanUIMessage(msg: YuanUIMessage): ChatMessage {
  // info 拼接文本内容
  const textParts = msg.parts.filter((p) => p.type === 'text') as TextPart[];
  const content = textParts.map((p) => p.text).join('\n');

  // info 提取思考内容
  const reasoningParts = msg.parts.filter((p) => p.type === 'reasoning') as ReasoningPart[];
  const thinking = reasoningParts.map((p) => p.text).join('\n') || undefined;

  // info 提取工具调用
  const toolCallParts = msg.parts.filter((p) => p.type === 'tool-call') as ToolCallPart[];
  const toolCalls: ToolCallRecord[] | undefined = toolCallParts.length > 0
    ? toolCallParts.map((p) => ({
        toolName: p.toolName,
        args: p.args,
        result: undefined,
        status: 'done' as const,
      }))
    : undefined;

  return {
    id: msg.id,
    role: msg.role,
    content,
    timestamp: msg.createdAt,
    thinking,
    toolCalls,
  };
}
