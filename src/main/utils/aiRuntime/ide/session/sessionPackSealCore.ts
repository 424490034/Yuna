/**
 * 会话包密封与导入
 *
 * 口径：
 * - 密封包为三段文本：版本头、base64url 载荷、sha256 校验，分段数必须精确；
 * - 密封前先做必填字段与路径安全校验；
 * - 导入按「空包 → 版本头 → 分段 → 格式 → 编码 → 体积 → 校验和 → 载荷」顺序校验；
 * - 引用附件不可用时只告警，不阻断导入。
 */

import { createHash } from 'node:crypto';

import {
  SESSION_PACK_MAGIC,
  SESSION_PACK_SCHEMA_VERSION,
  SESSION_PACK_VERSION,
} from './sessionPackConstants';
import {
  assertSessionPackPayload,
  normalizeSessionPackAttachment,
} from './sessionPackValidateCore';
import {
  SessionPackError,
  type SessionPackAttachment,
  type SessionPackOpenOptions,
  type SessionPackOpenResult,
  type SessionPackPayload,
  type SessionPackSealOptions,
  type SessionPackSealResult,
  type SessionPackWarning,
} from './sessionPackTypes';

/** 默认载荷上限（8 MiB） */
const DEFAULT_MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;

/** 版本头匹配 */
const HEADER_RE = /^([^/\s]+)\/(\d+)$/;

/** 校验段匹配 */
const CHECKSUM_RE = /^sha256:([0-9a-f]{64})$/;

/** 载荷编码匹配 */
const PAYLOAD_RE = /^[A-Za-z0-9_-]+$/;

/** 规范分段总数 */
const SEGMENT_COUNT = 3;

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
  // info 密封前完成必填字段与路径安全校验
  assertSessionPackPayload(payload);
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
  // info 分段数必须精确为三段，多余分段视为损坏
  if (lines.length !== SEGMENT_COUNT) {
    throw new SessionPackError('MALFORMED_PACKAGE', '会话包分段数量不符');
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
  assertSessionPackPayload(parsed);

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

export {
  normalizeSessionPackAttachment,
  SESSION_PACK_MAGIC,
  SESSION_PACK_SCHEMA_VERSION,
  SESSION_PACK_VERSION,
};

/** 重新导出附件类型，保持既有调用方类型可用 */
export type { SessionPackAttachment };
