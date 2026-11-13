import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  digestBytes,
  MAX_LEGACY_BYTES,
  safeLegacyComponent,
} from './profile';
import type { LegacyItemType, LegacyReason, LegacySessionEntry } from './types';

/** 单条会话最大条目数 */
export const MAX_LEGACY_ITEMS = 10000;

/** 单行最大长度 */
const MAX_LINE = 16384;

/** 已识别的普通选项 */
const KNOWN_OPTIONS = new Set([
  'gid',
  'dir',
  'out',
  'select-file',
  'pause',
  'continue',
  'max-connection-per-server',
  'split',
  'min-split-size',
  'max-download-limit',
  'max-upload-limit',
  'bt-seed-unverified',
  'seed-time',
  'seed-ratio',
  'bt-save-metadata',
  'bt-metadata-only',
  'check-integrity',
  'allow-overwrite',
  'auto-file-renaming',
  'file-allocation',
  'pause-metadata',
  'follow-torrent',
  'follow-metalink',
  'enable-peer-exchange',
  'bt-enable-lpd',
  'bt-force-encryption',
  'bt-load-saved-metadata',
  'bt-tracker',
]);

/** 请求相关选项 */
const REQUEST_OPTIONS = new Set([
  'header',
  'referer',
  'http-user',
  'http-passwd',
  'user-agent',
  'no-netrc',
]);

/** 代理相关选项 */
const PROXY_OPTIONS = new Set([
  'all-proxy',
  'all-proxy-user',
  'all-proxy-passwd',
  'http-proxy',
  'http-proxy-user',
  'http-proxy-passwd',
  'https-proxy',
  'https-proxy-user',
  'https-proxy-passwd',
  'ftp-proxy',
  'ftp-proxy-user',
  'ftp-proxy-passwd',
  'no-proxy',
  'proxy-method',
]);

/**
 * 判断选项名是否可公开
 * @param name 选项名
 * @returns 是否安全
 */
const safeOptionName = (name: string): boolean =>
  name.length <= 64 && /^[a-z0-9-]+$/.test(name);

/**
 * 判断请求文本是否有效
 * @param value 原始值
 * @returns 是否有效
 */
const validRequestText = (value: unknown): value is string =>
  typeof value === 'string' &&
  value.length <= MAX_LINE &&
  !Array.from(value).some((character) => {
    const code = character.charCodeAt(0);
    return code < 32 || code === 127;
  }) &&
  !/[\ud800-\udfff]/u.test(value);

/**
 * 识别资源类型
 * @param first 首个地址
 * @returns 任务类型
 */
export const recognizableType = (first: string | undefined): LegacyItemType => {
  if (!first) {
    return 'unknown';
  }
  if (/^https?:\/\//i.test(first)) {
    return 'http';
  }
  if (first.startsWith('magnet:?')) {
    return 'magnet';
  }
  return first.endsWith('.torrent') ? 'bt' : 'unknown';
};

/**
 * 解析旧版会话文本
 * 每个 URI 行后跟随缩进的 key=value 选项
 * @param bytes 会话内容
 * @returns 会话条目
 */
export const parseLegacySession = (
  bytes: Uint8Array,
): LegacySessionEntry[] => {
  if (bytes.byteLength > MAX_LEGACY_BYTES) {
    throw new Error('legacyImport.tooLarge');
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (text.includes('\0')) {
    throw new Error('legacyImport.invalidSource');
  }
  const entries: LegacySessionEntry[] = [];
  let lines: string[] = [];
  const flush = (): void => {
    if (!lines.length) {
      return;
    }
    if (entries.length >= MAX_LEGACY_ITEMS) {
      throw new Error('legacyImport.tooLarge');
    }
    const raw = lines.join('\n');
    const uris = lines[0].trim().split(/\t+/).filter(Boolean);
    const options: Record<string, string> = Object.create(null);
    const optionPairs: Array<readonly [string, string]> = [];
    const requestValues: Record<string, string[]> = Object.create(null);
    const ignored = new Set<string>();
    const trackers = new Set<string>();
    let reason: LegacyReason | null =
      lines.some((line) => line.length > MAX_LINE) || uris.length > 16
        ? 'invalid-record'
        : null;
    for (const line of lines.slice(1)) {
      const match = /^\s+([a-z0-9-]+)=(.*)$/.exec(line);
      if (!match) {
        reason = 'invalid-record';
        continue;
      }
      const [, key, value] = match;
      if (REQUEST_OPTIONS.has(key)) {
        if (key === 'no-netrc') {
          if (value === 'true') {
            options[key] = value;
            requestValues[key] = ['true'];
          }
          continue;
        }
        requestValues[key] ??= [];
        requestValues[key].push(value);
        continue;
      }
      if (!KNOWN_OPTIONS.has(key)) {
        if (
          safeOptionName(key) &&
          ignored.size < 64 &&
          (!PROXY_OPTIONS.has(key) || value !== '')
        ) {
          ignored.add(key);
        }
        continue;
      }
      optionPairs.push([key, value]);
      options[key] = value;
      if (key === 'bt-tracker') {
        for (const tracker of value.split(',')) {
          const trimmed = tracker.trim();
          if (trimmed && trimmed.length <= 2048 && !trimmed.includes('\0')) {
            trackers.add(trimmed);
          }
        }
      }
    }
    const gid =
      options.gid && /^[a-f\d]{16}$/i.test(options.gid)
        ? options.gid.toLowerCase()
        : null;
    if (options.gid && !gid) {
      reason = 'invalid-record';
    }
    const digest = digestBytes(raw);
    const itemKey = gid ? `gid:${gid}` : `entry:${digest}`;
    const requestOptions = Object.keys(requestValues).filter((key) =>
      requestValues[key].some(
        (value) =>
          value !== '' || key.endsWith('-user') || key.endsWith('-passwd'),
      ),
    );
    const entry: LegacySessionEntry = {
      itemKey,
      digest,
      gid,
      uris,
      options,
      optionPairs,
      requestOptions,
      ignoredOptions: [...ignored],
      reason,
      requestValues,
      trackers: [...trackers],
    };
    if (!entry.reason && requestOptions.length) {
      entry.reason = 'request-settings-required';
    }
    entries.push(entry);
    lines = [];
  };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) {
      continue;
    }
    if (!/^\s/.test(line)) {
      flush();
    }
    if (!lines.length && /^\s/.test(line)) {
      lines = ['invalid:', line];
    } else {
      lines.push(line);
    }
  }
  flush();
  const counts = new Map<string, number>();
  for (const entry of entries) {
    counts.set(entry.itemKey, (counts.get(entry.itemKey) ?? 0) + 1);
  }
  for (const entry of entries) {
    if ((counts.get(entry.itemKey) ?? 0) > 1) {
      entry.reason = 'invalid-record';
    }
  }
  return entries;
};

/**
 * 校验并解析请求选项值
 * @param entry 会话条目
 * @returns 可下发给引擎的请求选项
 */
export const buildRequestOptions = (
  entry: LegacySessionEntry,
  type: LegacyItemType,
): Record<string, string> => {
  const result: Record<string, string> = {};
  if (type !== 'http') {
    return result;
  }
  for (const key of entry.requestOptions) {
    const values = entry.requestValues[key] ?? [];
    if (!values.length) {
      continue;
    }
    const value = values[values.length - 1];
    if (!validRequestText(value)) {
      continue;
    }
    if (key === 'header') {
      const headers = values.filter(validRequestText);
      if (headers.length) {
        result.header = headers.join('\n');
      }
      continue;
    }
    if (key === 'referer' || key === 'http-user') {
      result[key] = value;
      continue;
    }
    if (key === 'http-passwd') {
      result[key] = value;
      continue;
    }
    if (key === 'user-agent') {
      result[key] = value;
    }
  }
  return result;
};

/**
 * 解析已选文件序号
 * @param value 原始选项
 * @param count 文件总数
 * @returns 文件序号（1 起）与是否已知
 */
export const parseSelectFile = (
  value: string | undefined,
  count: number,
): { files: number[]; known: boolean } => {
  if (!value) {
    return { files: [], known: false };
  }
  const result = new Set<number>();
  for (const range of value.split(',')) {
    const match = /^(\d+)(?:-(\d+))?$/.exec(range.trim());
    if (!match) {
      throw new Error('legacyImport.invalidSource');
    }
    const start = Number(match[1]);
    const end = Number(match[2] ?? match[1]);
    if (start < 1 || end < start || end > count || end - start > 10000) {
      throw new Error('legacyImport.invalidSource');
    }
    for (let index = start; index <= end; index += 1) {
      result.add(index);
    }
  }
  return {
    files: [...result].sort((left, right) => left - right),
    known: true,
  };
};

/**
 * 解析会话中的种子引用路径
 * @param root 来源根目录
 * @param uri 种子引用
 * @returns 规范化绝对路径
 */
export const resolveTorrentReference = (root: string, uri: string): string => {
  if (uri.startsWith('file:')) {
    return path.resolve(fileURLToPath(uri));
  }
  return path.isAbsolute(uri) ? path.resolve(uri) : path.resolve(root, uri);
};

/**
 * 提取安全的种子文件名
 * @param uri 种子引用
 * @returns 文件名或 null
 */
export const torrentReferenceName = (uri: string): string | null => {
  try {
    const reference = uri.startsWith('file:')
      ? fileURLToPath(uri)
      : uri;
    const name = path.basename(reference);
    return safeLegacyComponent(name) ? name : null;
  } catch {
    return null;
  }
};
