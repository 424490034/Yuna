/**
 * 会话包结构与载荷校验
 *
 * 口径：
 * - 密封前先校验必填字段，避免非法值拖到导入才暴露；
 * - 导入时按同一套规则复核结构、附件与路径；
 * - 条目必须是真实会话 entry 形状，非普通对象记录。
 */

import { createHash } from 'node:crypto';

import { isSessionEntry, type SessionEntry } from './sessionEntriesCore';
import { sanitizeSessionEntry } from './sessionEntrySerializeCore';
import {
  SESSION_PACK_MAGIC,
  SESSION_PACK_SCHEMA_VERSION,
} from './sessionPackConstants';
import { normalizeSessionPackPath } from './sessionPackPathCore';
import {
  SessionPackError,
  type SessionPackAttachment,
  type SessionPackAttachmentInput,
  type SessionPackPayload,
  type SessionPackSession,
} from './sessionPackTypes';

/** 判断是否普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 校验非空字符串 */
function requireText(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new SessionPackError('INVALID_PAYLOAD', message);
  }
  return value;
}

/** 校验会话摘要 */
export function assertSessionPackSession(value: unknown): asserts value is SessionPackSession {
  if (!isRecord(value)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话摘要');
  }
  requireText(value.threadId, '载荷结构缺失：会话 id');
  if (typeof value.title !== 'string') {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话标题');
  }
  if (typeof value.createdAt !== 'number' || !Number.isFinite(value.createdAt)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话创建时间');
  }
  if (value.cwd !== undefined) {
    if (typeof value.cwd !== 'string') {
      throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：工作目录');
    }
    normalizeSessionPackPath(value.cwd, 'cwd');
  }
}

/** 归一附件模式并校验必填字段 */
export function normalizeSessionPackAttachment(
  input: SessionPackAttachmentInput,
): SessionPackAttachment {
  const id = requireText(input.id, '附件缺少 id');
  const name = requireText(input.name, '附件缺少名称');
  const mode = input.mode ?? 'reference';
  const hasRef = typeof input.ref === 'string' && input.ref.trim().length > 0;
  const ref = hasRef
    ? normalizeSessionPackPath(input.ref as string, `附件引用地址（${name}）`)
    : undefined;
  if (mode === 'reference') {
    if (!ref) {
      throw new SessionPackError(
        'ATTACHMENT_REFERENCE_MISSING',
        `引用附件缺少引用地址：${name}（${id}）`,
      );
    }
    return { ...input, id, name, mode, ref };
  }
  if (typeof input.dataBase64 !== 'string' || input.dataBase64.length === 0) {
    throw new SessionPackError(
      'ATTACHMENT_DATA_MISSING',
      `内联附件缺少内容：${name}（${id}）`,
    );
  }
  const bytes = Buffer.from(input.dataBase64, 'base64');
  if (input.sha256 && createHash('sha256').update(bytes).digest('hex') !== input.sha256) {
    throw new SessionPackError(
      'ATTACHMENT_DIGEST_MISMATCH',
      `内联附件摘要不匹配：${name}（${id}）`,
    );
  }
  return { ...input, id, name, mode, ...(ref ? { ref } : {}) };
}

/** 校验附件结构 */
function assertAttachment(value: unknown): asserts value is SessionPackAttachment {
  if (!isRecord(value)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：附件条目');
  }
  if (value.mode !== 'reference' && value.mode !== 'inline') {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：附件模式');
  }
  normalizeSessionPackAttachment(value as unknown as SessionPackAttachmentInput);
}

/** 安全投影并校验条目序列 */
export function sanitizeSessionPackEntries(
  entries: readonly SessionEntry[],
): SessionEntry[] {
  if (!Array.isArray(entries)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话条目');
  }
  const safeEntries: SessionEntry[] = [];
  for (const entry of entries) {
    const safe = sanitizeSessionEntry(entry);
    if (!isSessionEntry(safe)) {
      throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话条目');
    }
    safeEntries.push(safe);
  }
  return safeEntries;
}

/** 校验载荷结构 */
export function assertSessionPackPayload(
  value: unknown,
): asserts value is SessionPackPayload {
  if (!isRecord(value)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失');
  }
  if (value.schema !== SESSION_PACK_MAGIC) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：schema 不符');
  }
  if (value.schemaVersion !== SESSION_PACK_SCHEMA_VERSION) {
    throw new SessionPackError(
      'INVALID_PAYLOAD',
      `载荷版本不兼容：${String(value.schemaVersion)}（支持 ${SESSION_PACK_SCHEMA_VERSION}）`,
    );
  }
  assertSessionPackSession(value.session);
  if (!Array.isArray(value.entries)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话条目');
  }
  for (const entry of value.entries) {
    if (!isSessionEntry(entry)) {
      throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话条目');
    }
  }
  if (!Array.isArray(value.attachments)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：附件列表');
  }
  for (const attachment of value.attachments) {
    assertAttachment(attachment);
  }
}
