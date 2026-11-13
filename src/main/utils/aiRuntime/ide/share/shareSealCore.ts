/**
 * 分享包密封与导入
 *
 * 口径：
 * - 密封包为三段文本：版本头、base64url 载荷、sha256 校验；
 * - 导入按「空包 → 版本头 → 分段 → 校验格式 → 编码 → 体积 → 校验和 → 载荷」顺序校验；
 * - 所有失败都抛出带稳定错误码的中文错误。
 */

import { createHash } from 'node:crypto';

import { SharePackageError } from './sharePackageError';
import type {
  ShareOpenOptions,
  ShareOpenResult,
  ShareSealOptions,
  ShareSealResult,
  ShareSnapshot,
} from './shareTypes';

/** 包格式标识 */
export const SHARE_PACKAGE_MAGIC = 'yuna-session-share';

/** 包格式版本 */
export const SHARE_PACKAGE_VERSION = 1;

/** 载荷结构版本 */
export const SHARE_PAYLOAD_SCHEMA_VERSION = 1;

/** 默认载荷上限（2 MiB） */
const DEFAULT_MAX_PAYLOAD_BYTES = 2 * 1024 * 1024;

/** 版本头匹配 */
const HEADER_RE = /^([^/\s]+)\/(\d+)$/;

/** 校验段匹配 */
const CHECKSUM_RE = /^sha256:([0-9a-f]{64})$/;

/** 载荷编码匹配 */
const PAYLOAD_RE = /^[A-Za-z0-9_-]+$/;

/** 重导出错误类型 */
export { SharePackageError };

/** 判断是否普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** 校验快照结构 */
function assertSnapshot(value: unknown): asserts value is ShareSnapshot {
  if (!isRecord(value)) {
    throw new SharePackageError('INVALID_PAYLOAD', '载荷结构缺失');
  }
  if (value.schema !== SHARE_PACKAGE_MAGIC) {
    throw new SharePackageError('INVALID_PAYLOAD', '载荷结构缺失：schema 不符');
  }
  if (value.schemaVersion !== SHARE_PAYLOAD_SCHEMA_VERSION) {
    throw new SharePackageError(
      'INVALID_PAYLOAD',
      `载荷版本不兼容：${String(value.schemaVersion)}（支持 ${SHARE_PAYLOAD_SCHEMA_VERSION}）`,
    );
  }
  if (typeof value.title !== 'string' || typeof value.createdAt !== 'number') {
    throw new SharePackageError('INVALID_PAYLOAD', '载荷结构缺失：标题或时间');
  }
  if (!isRecord(value.context)) {
    throw new SharePackageError('INVALID_PAYLOAD', '载荷结构缺失：上下文');
  }
  if (!Array.isArray(value.messages)) {
    throw new SharePackageError('INVALID_PAYLOAD', '载荷结构缺失：消息列表');
  }
  for (const message of value.messages) {
    if (!isRecord(message) || typeof message.role !== 'string' || typeof message.content !== 'string') {
      throw new SharePackageError('INVALID_PAYLOAD', '载荷结构缺失：消息条目');
    }
  }
}

/** 规范化文本：去 BOM、CRLF 转 LF、去首尾空白 */
function normalizePackageText(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
}

/** 密封快照为三段文本 */
export function sealSharePackage(snapshot: ShareSnapshot, options: ShareSealOptions = {}): ShareSealResult {
  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const bytes = Buffer.from(JSON.stringify(snapshot), 'utf8');
  if (bytes.byteLength > maxPayloadBytes) {
    throw new SharePackageError(
      'PAYLOAD_TOO_LARGE',
      `载荷超过上限：${bytes.byteLength} > ${maxPayloadBytes}`,
    );
  }
  const checksum = createHash('sha256').update(bytes).digest('hex');
  const text = `${SHARE_PACKAGE_MAGIC}/${SHARE_PACKAGE_VERSION}\n${bytes.toString('base64url')}\nsha256:${checksum}`;
  return { text, payloadBytes: bytes.byteLength, checksum };
}

/** 解析并校验密封包 */
export function openSharePackage(text: string, options: ShareOpenOptions = {}): ShareOpenResult {
  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;
  const normalized = normalizePackageText(text);
  if (!normalized) {
    throw new SharePackageError('EMPTY_PACKAGE', '分享包内容为空');
  }
  const lines = normalized.split('\n');
  const header = HEADER_RE.exec(lines[0]);
  if (!header || header[1] !== SHARE_PACKAGE_MAGIC) {
    throw new SharePackageError('MALFORMED_HEADER', '分享包版本头损坏');
  }
  if (lines.length < 3) {
    throw new SharePackageError('MALFORMED_PACKAGE', '分享包缺少载荷或校验段');
  }
  const version = Number(header[2]);
  if (version !== SHARE_PACKAGE_VERSION) {
    throw new SharePackageError(
      'UNSUPPORTED_VERSION',
      `分享包版本不兼容：${version}（支持 ${SHARE_PACKAGE_VERSION}）`,
    );
  }
  const checksumMatch = CHECKSUM_RE.exec(lines[2]);
  if (!checksumMatch) {
    throw new SharePackageError('MALFORMED_CHECKSUM', '分享包校验段格式非法');
  }
  const payloadText = lines[1];
  if (!PAYLOAD_RE.test(payloadText)) {
    throw new SharePackageError('INVALID_ENCODING', '分享包载荷编码非法');
  }
  const bytes = Buffer.from(payloadText, 'base64url');
  if (bytes.byteLength === 0) {
    throw new SharePackageError('INVALID_ENCODING', '分享包载荷编码非法');
  }
  if (bytes.byteLength > maxPayloadBytes) {
    throw new SharePackageError(
      'PAYLOAD_TOO_LARGE',
      `载荷超过上限：${bytes.byteLength} > ${maxPayloadBytes}`,
    );
  }
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== checksumMatch[1]) {
    throw new SharePackageError('CHECKSUM_MISMATCH', '分享包校验和不匹配');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new SharePackageError('INVALID_PAYLOAD', '载荷不是合法 JSON');
  }
  assertSnapshot(parsed);
  return {
    snapshot: parsed,
    payloadBytes: bytes.byteLength,
    checksum: actual,
    formatVersion: version,
  };
}
