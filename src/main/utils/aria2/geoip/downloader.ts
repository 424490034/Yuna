import { gunzipSync } from 'node:zlib';
import axios from 'axios';
import { parseGeoIpDatabase } from './parser';
import type { GeoIpDownloadResult } from './types';

/** 下载超时（毫秒） */
export const GEOIP_DOWNLOAD_TIMEOUT_MS = 60000;
/** 最小有效体积（字节） */
const MIN_VALID_BYTES = 16;

/** 判断是否为 gzip 数据 */
const isGzip = (buffer: Buffer): boolean =>
  buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;

/**
 * 从响应头推导版本
 * @param headers 响应头
 * @returns 版本标识
 */
const deriveVersion = (headers: Record<string, unknown>): string => {
  const etag = headers.etag ?? headers.ETag;
  if (typeof etag === 'string' && etag.length > 0) {
    return etag.replace(/"/g, '').slice(0, 64);
  }
  const lastModified = headers['last-modified'] ?? headers['Last-Modified'];
  if (typeof lastModified === 'string' && lastModified.length > 0) {
    return lastModified.slice(0, 64);
  }
  return new Date().toISOString();
};

/**
 * 下载并解析 GeoIP 文本数据库
 * @param url 下载地址
 * @param timeoutMs 超时时间
 * @returns 下载结果
 */
export const downloadGeoIpDatabase = async (
  url: string,
  timeoutMs = GEOIP_DOWNLOAD_TIMEOUT_MS,
): Promise<GeoIpDownloadResult> => {
  const response = await axios.get<ArrayBuffer>(url, {
    responseType: 'arraybuffer',
    timeout: timeoutMs,
    maxRedirects: 5,
    headers: { Accept: 'text/csv,text/plain,application/gzip,*/*' },
  });

  const raw = Buffer.from(response.data);
  const buffer = isGzip(raw) ? gunzipSync(raw) : raw;
  if (buffer.length < MIN_VALID_BYTES) {
    throw new Error(`数据库体积异常（${buffer.length} 字节）`);
  }
  const text = buffer.toString('utf8');
  const parsed = parseGeoIpDatabase(text);
  if (parsed.count === 0) {
    throw new Error('数据库解析失败：未找到有效 IP 段');
  }

  return {
    text,
    version: deriveVersion(
      (response.headers ?? {}) as Record<string, unknown>,
    ),
    sizeBytes: buffer.byteLength,
  };
};
