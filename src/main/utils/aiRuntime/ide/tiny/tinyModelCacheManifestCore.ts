/**
 * Tiny 清单核心：模型清单模式校验、文件路径校验与大小限制。
 */

import {
  DEFAULT_TINY_MODEL_MAX_BYTES,
  HARD_TINY_MODEL_MAX_BYTES,
  MAX_MANIFEST_FILES,
  TINY_MODEL_MANIFEST_VERSION,
  type TinyModelFileEntry,
  type TinyModelManifest,
  type TinyModelManifestExpectation,
  type TinyModelManifestValidation,
} from './tinyModelCacheTypes';

/**
 * 收敛模型大小上限。
 * @param value 原始上限
 * @returns 收敛后的上限
 */
export function clampMaxBytes(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) {
    return DEFAULT_TINY_MODEL_MAX_BYTES;
  }
  return Math.min(HARD_TINY_MODEL_MAX_BYTES, Math.max(1, Math.floor(value)));
}

/**
 * 归一化清单内的相对文件名。
 * @param name 原始文件名
 * @returns 安全相对路径（非法为 null）
 */
function normalizeRelativeName(name: string): string | null {
  /** 统一分隔符后的名称 */
  const normalized = name.replace(/\\/g, '/').trim();
  if (normalized.length === 0 || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) {
    return null;
  }
  /** 路径片段 */
  const segments = normalized.split('/');
  if (segments.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    return null;
  }
  return segments.join('/');
}

/**
 * 校验模型清单模式与大小限制。
 * @param raw 原始清单
 * @param expectation 期望字段与上限
 * @returns 校验结果
 */
export function validateTinyModelManifest(
  raw: unknown,
  expectation: TinyModelManifestExpectation,
): TinyModelManifestValidation {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { status: 'corrupt', manifest: null, reason: '清单不是对象' };
  }
  /** 原始清单对象 */
  const value = raw as Record<string, unknown>;
  if (value.schemaVersion !== TINY_MODEL_MANIFEST_VERSION) {
    return { status: 'corrupt', manifest: null, reason: '清单版本不支持' };
  }
  if (value.key !== expectation.modelKey || value.version !== expectation.version) {
    return { status: 'corrupt', manifest: null, reason: '清单模型标识不匹配' };
  }
  if (typeof value.totalBytes !== 'number' || !Number.isFinite(value.totalBytes) || value.totalBytes < 0) {
    return { status: 'corrupt', manifest: null, reason: '清单总大小非法' };
  }
  // info 声明总量超限直接按超大模型处理
  if (value.totalBytes > expectation.maxBytes) {
    return { status: 'oversize', manifest: null, reason: '模型超过大小上限' };
  }
  if (!Array.isArray(value.files) || value.files.length === 0 || value.files.length > MAX_MANIFEST_FILES) {
    return { status: 'corrupt', manifest: null, reason: '清单文件列表非法' };
  }
  /** 校验后的文件条目 */
  const files: TinyModelFileEntry[] = [];
  /** 已出现的文件名 */
  const names = new Set<string>();
  /** 文件总字节数 */
  let sumBytes = 0;
  for (const item of value.files) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return { status: 'corrupt', manifest: null, reason: '清单文件条目非法' };
    }
    /** 单条文件对象 */
    const entry = item as Record<string, unknown>;
    if (typeof entry.name !== 'string' || typeof entry.bytes !== 'number') {
      return { status: 'corrupt', manifest: null, reason: '清单文件条目字段缺失' };
    }
    /** 安全相对文件名 */
    const name = normalizeRelativeName(entry.name);
    if (!name || names.has(name) || !Number.isFinite(entry.bytes) || entry.bytes < 0) {
      return { status: 'corrupt', manifest: null, reason: '清单文件条目非法' };
    }
    if (entry.sha256 !== undefined && (typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(entry.sha256))) {
      return { status: 'corrupt', manifest: null, reason: '清单摘要非法' };
    }
    names.add(name);
    sumBytes += Math.floor(entry.bytes);
    files.push({ name, bytes: Math.floor(entry.bytes), sha256: entry.sha256 as string | undefined });
  }
  // info 文件总量超限或与声明不一致均拒绝
  if (sumBytes > expectation.maxBytes) {
    return { status: 'oversize', manifest: null, reason: '模型文件超过大小上限' };
  }
  if (sumBytes !== Math.floor(value.totalBytes)) {
    return { status: 'corrupt', manifest: null, reason: '清单总大小不一致' };
  }
  /** 校验后的清单 */
  const manifest: TinyModelManifest = {
    schemaVersion: TINY_MODEL_MANIFEST_VERSION,
    key: expectation.modelKey,
    version: expectation.version,
    files,
    totalBytes: sumBytes,
  };
  return { status: 'ok', manifest, reason: null };
}
