/**
 * persistTruncationCore — 落盘裁剪核心（默认开启）
 *
 * 会话消息写入磁盘前对超长字符串叶子裁剪：单条超 {@link MAX_PERSIST_CHARS} 截断并追加
 * {@link TRUNCATION_NOTICE}；签名/加密/内容寻址块与图片 base64 原子保全；只改叶子不改
 * 序列化文本，JSON 结构始终合法；无需裁剪的节点原样返回以保持结构共享。
 */

import type { PersistentMessagePart } from './session/types';

/** 单条持久化字符串上限（字符；落盘裁剪默认阈值） */
export const MAX_PERSIST_CHARS = 500_000;

/** 截断提示后缀（加载方据此识别已裁剪字符串） */
export const TRUNCATION_NOTICE = '\n\n[Session persistence truncated large content]';

/** 签名键：值绑定签名，截断即失效/无法解密，必须原样保全 */
const SIGNATURE_KEYS: ReadonlySet<string> = new Set([
  'thinkingSignature',
  'thoughtSignature',
  'textSignature',
]);

/** 原子块类型：provider 回放按字节校验，须整体保全 */
const ATOMIC_BLOCK_TYPES: ReadonlySet<string> = new Set([
  'anthropicServerTool',
  'anthropicCompaction',
  'cursorHistory',
  'geminiNativeContent',
]);

/** 落盘裁剪选项（maxChars 上限、enabled 开关，缺省均启用） */
export interface PersistTruncationOptions {
  maxChars?: number;
  enabled?: boolean;
}

/** 消息持久化裁剪入参（正文、parts 与选项） */
export interface PrepareMessagePersistenceInput {
  content: string;
  parts?: PersistentMessagePart[];
  options?: PersistTruncationOptions;
}

/** 消息持久化裁剪结果（parts 输入为 undefined 时保持 undefined） */
export interface PrepareMessagePersistenceResult {
  content: string;
  parts?: PersistentMessagePart[];
}

/** 值是否为已裁剪字符串（加载方迁移用） */
export function isPersistenceTruncatedString(value: unknown): value is string {
  return typeof value === 'string' && value.endsWith(TRUNCATION_NOTICE);
}

/** 非空字符串判定 */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/** 普通对象判定（排除数组与 null） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 签名键判定 */
function isSignatureKey(key: string | undefined): boolean {
  return key !== undefined && SIGNATURE_KEYS.has(key);
}

/** 签名/加密/内容寻址块与图片 base64 的原子保全判定 */
function isAtomicBlock(value: unknown, key: string | undefined): boolean {
  if (!isRecord(value)) {
    return false;
  }
  // info 任意键名携带非空签名即整体原子（签名覆盖同块其余字段，单独裁剪会失效）
  if (
    isNonEmptyString(value.thinkingSignature) ||
    isNonEmptyString(value.thoughtSignature) ||
    isNonEmptyString(value.textSignature)
  ) {
    return true;
  }
  if (typeof value.type === 'string') {
    if (ATOMIC_BLOCK_TYPES.has(value.type)) {
      return true;
    }
    // info redactedThinking/reasoning/image 均为字节敏感块（解密/回放/解码），原样保全
    if (
      (value.type === 'redactedThinking' && isNonEmptyString(value.data)) ||
      (value.type === 'reasoning' && isNonEmptyString(value.encrypted_content)) ||
      (value.type === 'image' && isNonEmptyString(value.data))
    ) {
      return true;
    }
  }
  // info preserveData.anthropicCompaction 载体无 type 标记，用父键识别
  if (key === 'anthropicCompaction' && isNonEmptyString(value.content)) {
    return true;
  }
  return false;
}

/** 截断字符串且不劈开代理对（非法 UTF-16） */
function truncateSurrogateSafe(value: string, maxLength: number): string {
  if (maxLength <= 0) return '';
  if (value.length <= maxLength) return value;
  const sliced = value.slice(0, maxLength);
  const last = sliced.charCodeAt(sliced.length - 1);
  // info 高点代理结尾说明劈开了代理对，回退一个码元
  if (last >= 0xd800 && last <= 0xdbff) {
    return sliced.slice(0, -1);
  }
  return sliced;
}

/** 判断节点下是否存在需要裁剪的字符串（用于未命中时保持结构共享） */
function needsTruncation(value: unknown, key: string | undefined, maxChars: number): boolean {
  if (value === null || value === undefined) {
    return false;
  }
  if (typeof value === 'string') {
    if (isSignatureKey(key)) {
      return false;
    }
    return value.length > maxChars;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (needsTruncation(item, key, maxChars)) {
        return true;
      }
    }
    return false;
  }
  if (isRecord(value)) {
    if (isAtomicBlock(value, key)) {
      return false;
    }
    for (const childKey of Object.keys(value)) {
      if (needsTruncation(value[childKey], childKey, maxChars)) {
        return true;
      }
    }
  }
  return false;
}

/** 递归裁剪节点（未命中原样返回以保持结构共享） */
function truncateNode(value: unknown, key: string | undefined, maxChars: number): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    if (isSignatureKey(key) || value.length <= maxChars) {
      return value;
    }
    const limit = Math.max(0, maxChars - TRUNCATION_NOTICE.length);
    return `${truncateSurrogateSafe(value, limit)}${TRUNCATION_NOTICE}`;
  }
  if (Array.isArray(value)) {
    if (!needsTruncation(value, key, maxChars)) {
      return value;
    }
    return value.map((item) => truncateNode(item, key, maxChars));
  }
  if (isRecord(value)) {
    if (isAtomicBlock(value, key) || !needsTruncation(value, key, maxChars)) {
      return value;
    }
    const rebuilt: Record<string, unknown> = {};
    for (const childKey of Object.keys(value)) {
      rebuilt[childKey] = truncateNode(value[childKey], childKey, maxChars);
    }
    return rebuilt;
  }
  return value;
}

/**
 * 落盘前裁剪任意持久化值（默认开启）。
 * @param value 原始持久化值
 * @param options 上限与开关
 * @returns 裁剪后的值（无需裁剪时为原引用）
 */
export function prepareForPersistence<T>(value: T, options?: PersistTruncationOptions): T {
  const maxChars = options?.maxChars ?? MAX_PERSIST_CHARS;
  const enabled = options?.enabled ?? true;
  if (!enabled || !Number.isFinite(maxChars) || maxChars <= 0) {
    return value;
  }
  return truncateNode(value, undefined, Math.floor(maxChars)) as T;
}

/** 结构化文本内容探测：形如 JSON 对象/数组 */
function looksLikeJson(text: string): boolean {
  const first = text.trimStart().charAt(0);
  return first === '{' || first === '[';
}

/**
 * 消息正文落盘裁剪：JSON 正文解析后按叶子裁（结构不破坏），纯文本按字符串裁。
 * @param content 消息正文
 * @param options 裁剪选项
 * @returns 裁剪后的正文
 */
export function prepareContentForPersistence(
  content: string,
  options?: PersistTruncationOptions,
): string {
  const maxChars = options?.maxChars ?? MAX_PERSIST_CHARS;
  const enabled = options?.enabled ?? true;
  if (!enabled || content.length <= maxChars) {
    return content;
  }
  if (looksLikeJson(content)) {
    try {
      const parsed: unknown = JSON.parse(content);
      const serialized = JSON.stringify(prepareForPersistence(parsed, options));
      if (typeof serialized === 'string') {
        return serialized;
      }
    } catch {
      // info 解析失败按纯文本处理，避免抛错中断落盘
    }
  }
  return prepareForPersistence(content, options);
}

/**
 * 消息落盘裁剪：正文与 parts 分别裁剪，签名块与图片 base64 原子保全。
 * @param input 消息正文、parts 与选项
 * @returns 裁剪后的正文与 parts
 */
export function prepareMessageForPersistence(
  input: PrepareMessagePersistenceInput,
): PrepareMessagePersistenceResult {
  const content = prepareContentForPersistence(input.content, input.options);
  if (input.parts === undefined) {
    return { content };
  }
  return {
    content,
    parts: prepareForPersistence(input.parts, input.options),
  };
}
