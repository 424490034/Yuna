// info 兼容映射 — ChatMessage ↔ YuanUIMessage 双向转换 + PersistentMessage → YuanUIMessage

import type { ChatMessage, ToolCallRecord } from '../types';
import type { YuanUIMessage, MessageStatus } from './message';
import type { TextPart, ReasoningPart, ToolCallPart, YuanMessagePart } from './parts';

// info PersistentMessage 响应结构（来自 sessions.ts getSession API）
// info 与主进程 PersistentMessagePart 结构兼容，但为避免跨进程 import 在此本地声明
// info parts 使用宽松类型 Record<string, unknown>[] 以兼容主进程 PersistentMessagePart（判别字符串不同）
export interface PersistentMessageResponse {
  // info 消息 ID
  id: string;
  // info 角色
  role: string;
  // info 文本内容
  content: string;
  // info 结构化 parts（兼容主进程 PersistentMessagePart，载荷可能在顶层或 data 中）
  parts?: Record<string, unknown>[];
  // info 创建时间戳
  createdAt: number;
  // info 消息状态（complete/error/aborted/pending）
  status: string;
  // info 父消息 ID（用于消息树分支构建）
  parentId?: string | null;
  // info 兄弟分组 ID（用于多模型并行/分支识别）
  siblingsGroupId?: string | null;
  // info 是否为活跃分支（主进程为 number 0/1，渲染端转为 boolean）
  isActiveBranch?: boolean | number;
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
// info 旧持久化 part 形状（type 无 data- 前缀、载荷在顶层）统一归一化为新形状
export function persistentMessageToYuanUIMessage(
  msg: PersistentMessageResponse,
): YuanUIMessage {
  // info 构建 parts：优先使用数据库中的结构化 parts，无则从 content 生成
  let parts: YuanMessagePart[];

  if (msg.parts && msg.parts.length > 0) {
    // info 数据库已有结构化 parts，归一化为新形状（补全 BasePart 必填字段）
    parts = msg.parts.map((p, i) => normalizeLegacyPart(p, `${msg.id}-part-${i}`, msg.createdAt));
  } else {
    // info 旧格式消息无 parts，从 content 生成单一 TextPart
    parts = [
      {
        id: `${msg.id}-text`,
        type: 'text',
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
      isActiveBranch: typeof msg.isActiveBranch === 'number' ? msg.isActiveBranch !== 0 : (msg.isActiveBranch ?? true),
      modelId: msg.modelId ?? undefined,
      totalTokens: msg.tokenUsage?.totalTokens,
      promptTokens: msg.tokenUsage?.inputTokens,
      completionTokens: msg.tokenUsage?.outputTokens,
    },
    createdAt: msg.createdAt,
    updatedAt: msg.createdAt,
  };
}

// info 旧持久化 part 归一化为新形状
// info 旧形状：{ type: 'error', message, code, ... }（载荷在顶层）
// info 新形状：{ type: 'data-error', data: { message, code, ... } }
function normalizeLegacyPart(
  p: Record<string, unknown>,
  fallbackId: string,
  fallbackTimestamp: number,
): YuanMessagePart {
  const legacyType = String(p.type ?? 'text');

  // info 已是新形状（data- 前缀）→ 原样返回
  if (legacyType.startsWith('data-')) {
    // info 特殊处理：旧版 data-translation 载荷在顶层（sourceText/translatedText/targetLanguage/targetLang）
    // info 需迁入 data 字段并归一化 targetLang → targetLanguage，否则新版消费者读取 part.data.* 得到 undefined
    if (legacyType === 'data-translation' && !p.data) {
      const { id, timestamp, type: _t, targetLang, ...payload } = p;
      const translation: Record<string, unknown> = {
        ...payload,
        sourceText: String((p as { sourceText?: unknown }).sourceText ?? ''),
        translatedText: String((p as { translatedText?: unknown }).translatedText ?? ''),
        targetLanguage:
          (p as { targetLanguage?: unknown }).targetLanguage ?? targetLang ?? '',
      };
      const built: Record<string, unknown> = {
        id: (id as string | undefined) ?? fallbackId,
        type: 'data-translation',
        timestamp: (timestamp as number | undefined) ?? fallbackTimestamp,
        data: translation,
      };
      return built as YuanMessagePart;
    }
    return p as YuanMessagePart;
  }

  // info 内置类型（text/reasoning/file）形状不变，仅补 id/timestamp
  if (legacyType === 'text' || legacyType === 'reasoning' || legacyType === 'file') {
    const built: Record<string, unknown> = {
      ...p,
      id: (p.id as string | undefined) ?? fallbackId,
      timestamp: (p.timestamp as number | undefined) ?? fallbackTimestamp,
    };
    return built as YuanMessagePart;
  }

  // info 自定义类型（error/citation/subagent/tool-call/tool-result/knowledge-ref/translation）
  // info 旧形状载荷在顶层 → 迁入 data 字段，type 加 data- 前缀
  const { id, timestamp, type: _type, ...payload } = p;
  const built: Record<string, unknown> = {
    id: (id as string | undefined) ?? fallbackId,
    type: `data-${legacyType}`,
    timestamp: (timestamp as number | undefined) ?? fallbackTimestamp,
    data: payload,
  };
  return built as YuanMessagePart;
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
        type: 'data-tool-call',
        id: toolPartId,
        timestamp: old.timestamp,
        data: {
          toolCallId: toolPartId,
          toolName: tc.toolName,
          args: tc.args,
          timestamp: old.timestamp,
        },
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
  const toolCallParts = msg.parts.filter(
    (p) => p.type === 'data-tool-call' || (p as { type?: string }).type === 'tool-call',
  ) as ToolCallPart[];
  const toolCalls: ToolCallRecord[] | undefined = toolCallParts.length > 0
    ? toolCallParts.map((p) => ({
        toolName: p.data.toolName,
        args: p.data.args,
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
