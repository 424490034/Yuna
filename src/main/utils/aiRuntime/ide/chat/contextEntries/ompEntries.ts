/**
 * 条目模型双向映射层
 *
 * 目的：本仓既有会话条目用 `kind` 判别 + 数值时间戳 + 字符串正文；
 * 另一种会话落库格式用 `type` 判别 + ISO 时间戳 + **结构化消息载荷**，并额外含
 * `service_tier_change` / `ttsr_injection` / `session_init` 三类条目。
 *
 * 本模块提供双向映射：读取参考形状会话时转为本仓条目；导出时转回参考形状，
 * 保证「历史断言/落库格式」与「内核条目」两套口径不互相污染。
 */
import {
  CONTEXT_ENTRY_VERSION,
  type ContextEntry,
} from './types';
import { blocksFromText, hasNonTextBlocks, parseMessageBlocks } from './messageBlocks';

/** 参考形状条目基类 */
export interface OmpEntryBase {
  /** 判别 */
  type: string;
  /** 条目 id */
  id: string;
  /** 父条目 id */
  parentId: string | null;
  /** ISO 时间戳 */
  timestamp: string;
}

/** 参考形状消息条目 */
export interface OmpMessageEntry extends OmpEntryBase {
  /** 判别 */
  type: 'message';
  /** 结构化消息载荷 */
  message: { role: string; content: unknown };
}

/** 参考形状压缩条目 */
export interface OmpCompactionEntry extends OmpEntryBase {
  /** 判别 */
  type: 'compaction';
  /** 摘要 */
  summary: string;
  /** 短摘要 */
  shortSummary?: string;
  /** 首个保留条目 id */
  firstKeptEntryId: string;
  /** 压缩前 token */
  tokensBefore: number;
  /** 原生回放覆盖到的条目 id */
  providerReplayThroughEntryId?: string;
  /** 扩展数据 */
  details?: unknown;
  /** 需跨压缩保留的数据 */
  preserveData?: Record<string, unknown>;
  /** 是否由扩展生成 */
  fromExtension?: boolean;
  /** 死路告警 */
  warning?: string;
}

/** 参考形状的其余条目（标签 / 标题 / 模式 / 重置 / 会话初始化 / 注入） */
export interface OmpOtherEntry extends OmpEntryBase {
  /** 判别 */
  type:
    | 'thinking_level_change'
    | 'model_change'
    | 'service_tier_change'
    | 'branch_summary'
    | 'custom'
    | 'custom_message'
    | 'label'
    | 'title_change'
    | 'mode_change'
    | 'reset_boundary'
    | 'ttsr_injection'
    | 'session_init'
    | 'model_usage';
  /** 其余字段按参考形状透传 */
  [key: string]: unknown;
}

/** 参考形状条目联合 */
export type OmpSessionEntry = OmpMessageEntry | OmpCompactionEntry | OmpOtherEntry;

/** 时间戳转 ISO（非法值回退当前时间） */
function toIso(timestamp: number): string {
  const safe = Number.isFinite(timestamp) && timestamp > 0 ? timestamp : Date.now();
  return new Date(safe).toISOString();
}

/** ISO 转毫秒（非法值回退 0） */
function fromIso(timestamp: unknown): number {
  if (typeof timestamp !== 'string') {
    return 0;
  }
  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * 本仓条目 → 参考形状
 *
 * @param entry 本仓条目
 * @returns 参考形状条目
 */
export function toOmpEntry(entry: ContextEntry): OmpSessionEntry {
  const base: OmpEntryBase = {
    type: entry.kind,
    id: entry.id,
    parentId: entry.parentId ?? null,
    timestamp: toIso(entry.timestamp),
  };
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    return {
      ...base,
      type: 'message',
      // info 结构化条目优先输出块，纯文本仍输出字符串以保持参考形状
      message: {
        role: entry.role,
        content:
          entry.kind === 'message' && entry.blocks && hasNonTextBlocks(entry.blocks)
            ? entry.blocks
            : entry.content,
      },
    };
  }
  if (entry.kind === 'compaction') {
    return {
      ...base,
      type: 'compaction',
      summary: entry.summary,
      firstKeptEntryId: entry.firstKeptEntryId,
      tokensBefore: entry.tokensBefore,
      ...(entry.tokensAfter === undefined ? {} : { tokensAfter: entry.tokensAfter }),
      ...(entry.warning ? { warning: entry.warning } : {}),
    };
  }
  // info 其余类型按参考判别输出，字段按本仓条目透传
  return {
    ...base,
    type: entry.kind,
    ...(entry as unknown as Record<string, unknown>),
  } as OmpOtherEntry;
}

/**
 * 参考形状 → 本仓条目
 *
 * @param raw 参考形状条目
 * @returns 本仓条目；无法识别返回 null
 */
export function fromOmpEntry(raw: unknown): ContextEntry | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const id = typeof record.id === 'string' ? record.id : '';
  if (!id) {
    return null;
  }
  const type = typeof record.type === 'string' ? record.type : '';
  const base = {
    id,
    parentId: typeof record.parentId === 'string' ? record.parentId : null,
    timestamp: fromIso(record.timestamp),
    version: CONTEXT_ENTRY_VERSION,
  };

  if (type === 'message') {
    const message = (record.message ?? {}) as { role?: unknown; content?: unknown };
    const role = typeof message.role === 'string' ? message.role : 'user';
    const safeRole: 'user' | 'assistant' | 'tool' | 'system' =
      role === 'user' || role === 'assistant' || role === 'tool' || role === 'system' ? role : 'user';
    const content =
      typeof message.content === 'string' ? message.content : JSON.stringify(message.content ?? '');
    // info 参考形状的数组内容按结构化块解析，解析失败退回文本投影
    const blocks =
      parseMessageBlocks(message.content) ?? blocksFromText(content);
    return { ...base, kind: 'message', role: safeRole, content, blocks };
  }
  if (type === 'compaction') {
    return {
      ...base,
      kind: 'compaction',
      summary: typeof record.summary === 'string' ? record.summary : '',
      firstKeptEntryId: typeof record.firstKeptEntryId === 'string' ? record.firstKeptEntryId : '',
      tokensBefore: typeof record.tokensBefore === 'number' ? record.tokensBefore : 0,
      ...(typeof record.tokensAfter === 'number' ? { tokensAfter: record.tokensAfter } : {}),
      ...(typeof record.warning === 'string' ? { warning: record.warning } : {}),
    };
  }
  // info 其余类型按本仓判别映射；仅外部格式存在的三类条目转为自定义条目（保留原始载荷）
  const kindMap: Record<string, ContextEntry['kind']> = {
    thinking_level_change: 'thinking_level_change',
    model_change: 'model_change',
    branch_summary: 'branch_summary',
    custom: 'custom',
    custom_message: 'custom_message',
    label: 'label',
    title_change: 'title_change',
    mode_change: 'mode_change',
    reset_boundary: 'reset_boundary',
    model_usage: 'model_usage',
  };
  const kind = kindMap[type];
  if (kind) {
    const { type: _type, id: _id, parentId: _parentId, timestamp: _timestamp, ...rest } = record;
    return { ...base, kind, ...rest } as ContextEntry;
  }
  if (type === 'service_tier_change' || type === 'ttsr_injection' || type === 'session_init') {
    return { ...base, kind: 'custom', data: record };
  }
  return null;
}
