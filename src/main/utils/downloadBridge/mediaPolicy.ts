import { LIMITS } from './constants';
import { BridgeError } from './errors';
import type { DownloadMediaInfo, MediaPlaylistType, MediaStreamKind } from './types';
import { sanitizeFilename, sanitizeReferer } from './urlPolicy';

/** 媒体清单路径后缀 */
const MEDIA_MANIFEST_SUFFIXES: Record<MediaStreamKind, string> = {
  hls: '.m3u8',
  dash: '.mpd',
};

/** 允许透传的媒体请求头 */
const SAFE_HEADER_NAMES = new Set([
  'accept',
  'accept-language',
  'origin',
  'range',
]);

/** 安全请求头名称展示映射 */
const SAFE_HEADER_DISPLAY: Record<string, string> = {
  accept: 'Accept',
  'accept-language': 'Accept-Language',
  origin: 'Origin',
  range: 'Range',
};

/** 媒体请求头数量上限 */
const MAX_HEADER_COUNT = 8;

/** 单个媒体请求头长度上限 */
const MAX_HEADER_VALUE_LENGTH = 1024;

/** 媒体清单类型集合 */
const PLAYLIST_TYPES: MediaPlaylistType[] = ['master', 'media', 'unknown'];

/**
 * 判断是否为对象记录
 * @param value 未知值
 * @returns 是否为普通对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * 判断媒体流类型
 * @param value 未知值
 * @returns 媒体流类型
 */
const readMediaKind = (value: unknown): MediaStreamKind => {
  if (value === 'hls' || value === 'dash') {
    return value;
  }
  throw new BridgeError('media-unsupported', '媒体流类型不受支持', 400);
};

/**
 * 读取可选媒体清单类型
 * @param value 未知值
 * @returns 清单类型
 */
const readPlaylistType = (value: unknown): MediaPlaylistType | undefined => {
  if (typeof value !== 'string') {
    return undefined;
  }
  return PLAYLIST_TYPES.includes(value as MediaPlaylistType)
    ? (value as MediaPlaylistType)
    : undefined;
};

/**
 * 读取可选布尔值
 * @param value 未知值
 * @returns 布尔值
 */
const readBoolean = (value: unknown): boolean | undefined =>
  typeof value === 'boolean' ? value : undefined;

/**
 * 从地址读取清单后缀
 * @param rawUrl 原始地址
 * @returns 小写路径
 */
const readUrlPath = (rawUrl: string): string => {
  try {
    return new URL(rawUrl).pathname.toLowerCase();
  } catch {
    return '';
  }
};

/**
 * 判断地址是否为媒体清单
 * @param rawUrl 原始地址
 * @returns 是否清单地址
 */
export const isMediaManifestUrl = (rawUrl: string): boolean => {
  const path = readUrlPath(rawUrl);
  return path.endsWith('.m3u8') || path.endsWith('.mpd');
};

/**
 * 推断地址对应的媒体流类型
 * @param rawUrl 原始地址
 * @returns 媒体流类型
 */
export const mediaKindFromUrl = (rawUrl: string): MediaStreamKind | null => {
  const path = readUrlPath(rawUrl);
  if (path.endsWith(MEDIA_MANIFEST_SUFFIXES.hls)) {
    return 'hls';
  }
  return path.endsWith(MEDIA_MANIFEST_SUFFIXES.dash) ? 'dash' : null;
};

/**
 * 规范化媒体流信息
 * @param value 原始媒体信息
 * @returns 规范化媒体信息
 */
export const normalizeMediaInfo = (
  value: unknown,
): DownloadMediaInfo | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new BridgeError('protocol', '媒体流信息格式不合法', 400);
  }
  const kind = readMediaKind(value.kind);
  const playlistType = readPlaylistType(value.playlistType);
  const masterUrl =
    typeof value.masterUrl === 'string' && value.masterUrl.length <= LIMITS.url
      ? value.masterUrl
      : undefined;
  const variantCount =
    typeof value.variantCount === 'number' &&
    Number.isInteger(value.variantCount) &&
    value.variantCount >= 0 &&
    value.variantCount <= 1000
      ? value.variantCount
      : undefined;
  return {
    kind,
    playlistType,
    masterUrl,
    variantCount,
    drm: readBoolean(value.drm),
    encrypted: readBoolean(value.encrypted),
    sourcePage: sanitizeReferer(value.sourcePage),
  };
};

/**
 * 校验媒体流是否可以提交下载
 * @param rawUrl 媒体地址
 * @param media 媒体信息
 */
export const assertMediaPolicy = (
  rawUrl: string,
  media: DownloadMediaInfo | undefined,
): void => {
  if (!media) {
    return;
  }
  if (media.drm || media.encrypted) {
    throw new BridgeError('media-protected', '不支持 DRM 或加密媒体流', 400);
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new BridgeError('invalid-url', '媒体地址无法解析', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BridgeError('media-unsupported', '媒体流仅支持 HTTP 或 HTTPS', 400);
  }
  const expected = MEDIA_MANIFEST_SUFFIXES[media.kind];
  if (!parsed.pathname.toLowerCase().endsWith(expected)) {
    throw new BridgeError('media-unsupported', '媒体地址不是受支持的清单', 400);
  }
  if (media.masterUrl && !isMediaManifestUrl(media.masterUrl)) {
    throw new BridgeError('media-unsupported', '媒体主清单地址不合法', 400);
  }
};

/**
 * 规范化媒体建议文件名
 * @param rawUrl 媒体地址
 * @param media 媒体信息
 * @returns 建议文件名
 */
export const deriveMediaFilename = (
  rawUrl: string,
  media: DownloadMediaInfo | undefined,
): string | undefined => {
  if (!media) {
    return undefined;
  }
  const suffix = MEDIA_MANIFEST_SUFFIXES[media.kind];
  const path = readUrlPath(rawUrl);
  const base = path.split('/').pop() ?? '';
  if (base && base.endsWith(suffix)) {
    return sanitizeFilename(base);
  }
  return `media${suffix}`;
};

/**
 * 构建仅含安全头的请求头行
 * @param value 原始请求头
 * @returns 请求头行
 */
export const buildSafeHeaderLines = (value: unknown): string[] => {
  if (value === undefined || value === null) {
    return [];
  }
  if (!isRecord(value)) {
    throw new BridgeError('protocol', '请求头格式不合法', 400);
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_HEADER_COUNT) {
    throw new BridgeError('protocol', '请求头数量超出限制', 400);
  }
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const [rawName, rawValue] of entries) {
    const name = rawName.toLowerCase();
    if (!SAFE_HEADER_NAMES.has(name) || seen.has(name)) {
      continue;
    }
    if (typeof rawValue !== 'string') {
      continue;
    }
    if (rawValue.length === 0 || rawValue.length > MAX_HEADER_VALUE_LENGTH) {
      continue;
    }
    if (/[\r\n]/.test(rawValue)) {
      throw new BridgeError('protocol', '请求头包含非法字符', 400);
    }
    seen.add(name);
    lines.push(`${SAFE_HEADER_DISPLAY[name]}: ${rawValue.trim()}`);
  }
  return lines;
};
