/**
 * 会话片段分享
 *
 * 口径：
 * - 只负责片段装配、编号、有效期与本地存取，上传通道由调用方接入；
 * - 文本默认按角色分段，超长截断并标记；可注入脱敏函数；
 * - 过期或已消费的片段不再返回，避免重复分发。
 */

/** 来源消息 */
export interface ClipSourceMessage {
  /** 角色 */
  role: string;
  /** 正文 */
  content: string;
}

/** 片段来源锚点（用于回查会话与消息位置） */
export interface ClipAnchor {
  /** 会话 id */
  threadId?: string;
  /** 会话文件路径 */
  sessionFile?: string;
  /** 来源消息 id */
  messageIds?: readonly string[];
  /** 起始消息下标（0 起） */
  startIndex?: number;
  /** 结束消息下标（0 起） */
  endIndex?: number;
}

/** 片段定位地址前缀 */
export const CLIP_LOCATOR_PREFIX = 'session-clip://';

/** 创建选项 */
export interface ClipCreateOptions {
  /** 标题 */
  title?: string;
  /** 有效期（毫秒） */
  ttlMs?: number;
  /** 当前时间 */
  now?: number;
  /** 脱敏函数 */
  redact?: (text: string) => string;
  /** 最大字符数 */
  maxChars?: number;
  /** 来源锚点 */
  anchor?: ClipAnchor;
}

/** 片段载荷 */
export interface ClipPayload {
  /** 片段编号 */
  id: string;
  /** 标题 */
  title: string;
  /** 正文 */
  text: string;
  /** 创建时间 */
  createdAt: number;
  /** 过期时间 */
  expiresAt: number;
  /** 消息条数 */
  messageCount: number;
  /** 是否发生截断 */
  truncated: boolean;
  /** 来源锚点 */
  anchor?: ClipAnchor;
}

/** 本地片段库 */
export interface ClipStore {
  /** 写入片段 */
  put(payload: ClipPayload): void;
  /** 读取片段（过期不可见并清理） */
  get(id: string, now?: number): ClipPayload | undefined;
  /** 消费片段（读取后删除） */
  consume(id: string, now?: number): ClipPayload | undefined;
  /** 撤销片段 */
  revoke(id: string): boolean;
  /** 当前数量 */
  size(): number;
  /** 清理过期片段，返回清理数量 */
  sweep(now?: number): number;
}

/** 默认有效期（1 小时） */
const DEFAULT_TTL_MS = 60 * 60 * 1000;

/** 默认最大字符数 */
const DEFAULT_MAX_CHARS = 20000;

/** 角色显示名 */
const ROLE_LABEL: Record<string, string> = {
  user: '用户',
  assistant: '助手',
  tool: '工具',
  system: '系统',
};

/** FNV-1a 哈希 */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * 创建片段载荷
 *
 * @param messages 来源消息
 * @param options 选项
 * @returns 片段
 */
export function createClipPayload(
  messages: readonly ClipSourceMessage[],
  options: ClipCreateOptions = {},
): ClipPayload {
  const now = options.now ?? Date.now();
  const redact = options.redact ?? ((text: string) => text);
  const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;
  const title = redact(options.title ?? '会话片段');

  const composed = messages
    .map((message) => {
      const label = ROLE_LABEL[message.role] ?? message.role;
      return `[${label}]\n${message.content}`;
    })
    .join('\n\n');
  const redacted = redact(composed);
  const truncated = redacted.length > maxChars;
  const text = truncated ? `${redacted.slice(0, maxChars)}\n…（已截断）` : redacted;

  return {
    id: `clip-${fnv1a(text)}-${now.toString(36)}`,
    title,
    text,
    createdAt: now,
    expiresAt: now + Math.max(1000, options.ttlMs ?? DEFAULT_TTL_MS),
    messageCount: messages.length,
    truncated,
    ...(options.anchor ? { anchor: options.anchor } : {}),
  };
}

/**
 * 生成片段定位地址
 *
 * @param id 片段编号
 * @returns 定位地址
 */
export function formatClipLocator(id: string): string {
  return `${CLIP_LOCATOR_PREFIX}${id}`;
}

/**
 * 解析片段定位地址或裸编号
 *
 * @param text 输入文本
 * @returns 片段编号；非片段引用返回 null
 */
export function parseClipLocator(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  const stripped = trimmed.startsWith(CLIP_LOCATOR_PREFIX)
    ? trimmed.slice(CLIP_LOCATOR_PREFIX.length)
    : trimmed.startsWith('clip://')
      ? trimmed.slice('clip://'.length)
      : trimmed;
  return /^clip-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/.test(stripped) ? stripped : null;
}

/**
 * 创建本地片段库
 *
 * @returns 片段库
 */
export function createClipStore(): ClipStore {
  const items = new Map<string, ClipPayload>();

  /** 读取未过期片段 */
  const get = (id: string, now = Date.now()): ClipPayload | undefined => {
    const payload = items.get(id);
    if (!payload) return undefined;
    if (now >= payload.expiresAt) {
      items.delete(id);
      return undefined;
    }
    return payload;
  };

  return {
    put: (payload) => {
      items.set(payload.id, payload);
    },
    get,
    consume: (id, now = Date.now()) => {
      const payload = get(id, now);
      if (payload) items.delete(id);
      return payload;
    },
    revoke: (id) => items.delete(id),
    size: () => items.size,
    sweep: (now = Date.now()) => {
      let removed = 0;
      for (const [id, payload] of items) {
        if (now >= payload.expiresAt) {
          items.delete(id);
          removed += 1;
        }
      }
      return removed;
    },
  };
}
