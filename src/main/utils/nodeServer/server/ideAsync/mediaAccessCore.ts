/**
 * 媒体预览访问核心：扩展名 → MIME / kind、单段 Range 解析、一次性读取 token。
 * 纯函数与内存表不依赖 Express/Electron，便于单测与端点复用。
 */

import { randomUUID } from 'node:crypto';
import {
  mediaMimeForPath,
  mediaPreviewKindFromPath,
  type MediaPreviewKind,
} from '../../../../../shared/mediaPreview';

export { mediaMimeForPath, mediaPreviewKindFromPath, type MediaPreviewKind };

/** 单段字节范围（闭区间；null=忽略 Range 或不可满足） */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * 解析 `Range: bytes=...` 单段范围。
 * 仅接受单段；非法/越界返回 null（调用方回落完整 200 响应）。
 */
export function parseByteRange(header: string | undefined, size: number): ByteRange | null {
  if (!header || !Number.isFinite(size) || size <= 0) {
    return null;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) {
    return null;
  }
  const rawStart = match[1];
  const rawEnd = match[2];
  if (!rawStart && !rawEnd) {
    return null;
  }
  if (!rawStart) {
    // 后缀范围：bytes=-N 取文件末尾 N 字节
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) {
      return null;
    }
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(rawStart);
  if (!Number.isSafeInteger(start) || start < 0 || start >= size) {
    return null;
  }
  if (!rawEnd) {
    return { start, end: size - 1 };
  }
  const end = Number(rawEnd);
  if (!Number.isSafeInteger(end) || end < start) {
    return null;
  }
  return { start, end: Math.min(end, size - 1) };
}

/** 一次性媒体读取 token 缺省有效期（10 分钟） */
export const MEDIA_TOKEN_TTL_MS = 10 * 60 * 1000;

/** 媒体读取 token 记录（绑定窗口与目标文件） */
export interface MediaTokenRecord {
  token: string;
  absPath: string;
  mime: string;
  size: number;
  winId: string;
  expiresAt: number;
}

/** 进程内 token 表（token 不可预测，仅本窗口可用） */
const mediaTokens = new Map<string, MediaTokenRecord>();

/** 内存上限：防止长期运行累积（超限淘汰最早插入项） */
const MEDIA_TOKEN_MAX_ENTRIES = 512;

function pruneExpired(now: number): void {
  for (const [token, record] of mediaTokens) {
    if (record.expiresAt <= now) {
      mediaTokens.delete(token);
    }
  }
  while (mediaTokens.size > MEDIA_TOKEN_MAX_ENTRIES) {
    const oldest = mediaTokens.keys().next().value;
    if (typeof oldest !== 'string') {
      break;
    }
    mediaTokens.delete(oldest);
  }
}

/** 签发媒体读取 token */
export function issueMediaToken(
  input: { absPath: string; mime: string; size: number; winId: string },
  opts?: { now?: number; createId?: () => string }
): MediaTokenRecord {
  const now = opts?.now ?? Date.now();
  pruneExpired(now);
  const token = opts?.createId?.() ?? randomUUID();
  const record: MediaTokenRecord = {
    token,
    absPath: input.absPath,
    mime: input.mime,
    size: input.size,
    winId: input.winId,
    expiresAt: now + MEDIA_TOKEN_TTL_MS,
  };
  mediaTokens.set(token, record);
  return record;
}

/** 解析 token；过期/窗口不匹配返回 null 并顺带清理过期项 */
export function resolveMediaToken(
  token: string,
  input: { winId: string; now?: number }
): MediaTokenRecord | null {
  const now = input.now ?? Date.now();
  pruneExpired(now);
  const record = mediaTokens.get(token);
  if (!record) {
    return null;
  }
  if (record.winId !== input.winId) {
    return null;
  }
  return record;
}

/** 清空 token 表（测试与窗口生命周期复位用） */
export function clearMediaTokensForTest(): void {
  mediaTokens.clear();
}
