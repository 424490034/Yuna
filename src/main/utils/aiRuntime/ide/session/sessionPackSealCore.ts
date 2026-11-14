/**
 * 会话包密封与导入
 *
 * 口径：
 * - 密封包为三段文本：版本头、base64url 载荷、sha256 校验；
 * - 导入按「空包 → 版本头 → 分段 → 校验格式 → 编码 → 体积 → 校验和 → 载荷」顺序校验；
 * - 引用附件不可用时只告警，不阻断导入。
 */

import { createHash } from 'node:crypto';

import {
  SessionPackError,
  type SessionPackAttachment,
  type SessionPackAttachmentInput,
  type SessionPackOpenOptions,
  type SessionPackOpenResult,
  type SessionPackPayload,
  type SessionPackSealOptions,
  type SessionPackSealResult,
  type SessionPackSession,
  type SessionPackWarning,
} from './sessionPackTypes';

/** 包格式标识 */
export const SESSION_PACK_MAGIC = 'yuna-session-pack';

/** 包格式版本 */
export const SESSION_PACK_VERSION = 1;

/** 载荷结构版本 */
export const SESSION_PACK_SCHEMA_VERSION = 1;

/** 默认载荷上限（8 MiB） */
const DEFAULT_MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;

/** 版本头匹配 */
const HEADER_RE = /^([^/\s]+)\/(\d+)$/;

/** 校验段匹配 */
const CHECKSUM_RE = /^sha256:([0-9a-f]{64})$/;

/** 载荷编码匹配 */
const PAYLOAD_RE = /^[A-Za-z0-9_-]+$/;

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
function assertSession(value: unknown): asserts value is SessionPackSession {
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
}

/** 归一附件模式并校验必填字段 */
export function normalizeSessionPackAttachment(
  input: SessionPackAttachmentInput,
): SessionPackAttachment {
  const id = requireText(input.id, '附件缺少 id');
  const name = requireText(input.name, '附件缺少名称');
  const mode = input.mode ?? 'reference';
  if (mode === 'reference') {
    if (typeof input.ref !== 'string' || input.ref.trim().length === 0) {
      throw new SessionPackError(
        'ATTACHMENT_REFERENCE_MISSING',
        `引用附件缺少引用地址：${name}（${id}）`,
      );
    }
    return { ...input, id, name, mode };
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
  return { ...input, id, name, mode };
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

/** 校验载荷结构 */
function assertPayload(value: unknown): asserts value is SessionPackPayload {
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
  assertSession(value.session);
  if (!Array.isArray(value.entries)) {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷结构缺失：会话条目');
  }
  for (const entry of value.entries) {
    if (!isRecord(entry)) {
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

/** 规范化文本：去 BOM、CRLF 转 LF、去首尾空白 */
function normalizePackageText(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
}

/** 密封会话载荷为三段文本 */
export function sealSessionPack(
  payload: SessionPackPayload,
  options: SessionPackSealOptions = {},
): SessionPackSealResult {
  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const bytes = Buffer.from(JSON.stringify(payload), 'utf8');
  if (bytes.byteLength > maxPayloadBytes) {
    throw new SessionPackError(
      'PAYLOAD_TOO_LARGE',
      `载荷超过上限：${bytes.byteLength} > ${maxPayloadBytes}`,
    );
  }
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const text = `${SESSION_PACK_MAGIC}/${SESSION_PACK_VERSION}\n${bytes.toString('base64url')}\nsha256:${checksum}`;
  return { text, payload, payloadBytes: bytes.byteLength, checksum };
}

/** 解析并校验会话包 */
export function openSessionPack(
  text: string,
  options: SessionPackOpenOptions = {},
): SessionPackOpenResult {
  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const normalized = normalizePackageText(text);
  if (!normalized) {
    throw new SessionPackError('EMPTY_PACKAGE', '会话包内容为空');
  }
  const lines = normalized.split('\n');
  const header = HEADER_RE.exec(lines[0]);
  if (!header || header[1] !== SESSION_PACK_MAGIC) {
    throw new SessionPackError('MALFORMED_HEADER', '会话包版本头损坏');
  }
  if (lines.length < 3) {
    throw new SessionPackError('MALFORMED_PACKAGE', '会话包缺少载荷或校验段');
  }
  const version = Number(header[2]);
  if (version !== SESSION_PACK_VERSION) {
    throw new SessionPackError(
      'UNSUPPORTED_VERSION',
      `会话包版本不兼容：${version}（支持 ${SESSION_PACK_VERSION}）`,
    );
  }
  const checksumMatch = CHECKSUM_RE.exec(lines[2]);
  if (!checksumMatch) {
    throw new SessionPackError('MALFORMED_CHECKSUM', '会话包校验段格式非法');
  }
  const payloadText = lines[1];
  if (!PAYLOAD_RE.test(payloadText)) {
    throw new SessionPackError('INVALID_ENCODING', '会话包载荷编码非法');
  }
  const bytes = Buffer.from(payloadText, 'base64url');
  if (bytes.byteLength === 0) {
    throw new SessionPackError('INVALID_ENCODING', '会话包载荷编码非法');
  }
  if (bytes.byteLength > maxPayloadBytes) {
    throw new SessionPackError(
      'PAYLOAD_TOO_LARGE',
      `载荷超过上限：${bytes.byteLength} > ${maxPayloadBytes}`,
    );
  }
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== checksumMatch[1]) {
    throw new SessionPackError('CHECKSUM_MISMATCH', '会话包校验和不匹配');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new SessionPackError('INVALID_PAYLOAD', '载荷不是合法 JSON');
  }
  assertPayload(parsed);

  const warnings: SessionPackWarning[] = [];
  if (options.isAttachmentAvailable) {
    for (const attachment of parsed.attachments) {
      if (attachment.mode !== 'reference') continue;
      if (options.isAttachmentAvailable(attachment)) continue;
      warnings.push({
        code: 'MISSING_ATTACHMENT',
        message: `附件缺失：${attachment.name}（${attachment.id}）引用不可用`,
        attachmentId: attachment.id,
      });
    }
  }

  return {
    payload: parsed,
    payloadBytes: bytes.byteLength,
    checksum: actual,
    formatVersion: version,
    warnings,
  };
}
