import { gunzipSync } from 'node:zlib';
import axios from 'axios';
import { createMmdbReader, isMmdbBuffer } from './mmdb';
import { parseGeoIpDatabase } from './parser';
import type { GeoIpDatabase, GeoIpDownloadResult } from './types';

/** 下载超时（毫秒） */
export const GEOIP_DOWNLOAD_TIMEOUT_MS = 60000;
/** 最小有效体积（字节） */
const MIN_VALID_BYTES = 16;
/** 默认压缩体积上限（字节） */
const DEFAULT_MAX_COMPRESSED_BYTES = 128 * 1024 * 1024;
/** 默认解压体积上限（字节） */
const DEFAULT_MAX_DECOMPRESSED_BYTES = 256 * 1024 * 1024;

/** 下载体积限制 */
export interface GeoIpDownloadLimits {
  /** 压缩体积上限 */
  maxCompressedBytes: number;
  /** 解压体积上限 */
  maxDecompressedBytes: number;
}

/** 判断是否为 gzip 数据 */
const isGzip = (buffer: Buffer): boolean =>
  buffer.length >= 2 && buffer[0] === 0x1f && buffer[1] === 0x8b;

/**
 * 解压 gzip 数据并限制输出体积
 * @param raw 压缩数据
 * @param maxDecompressedBytes 输出上限
 * @returns 解压数据
 */
const decompressGzip = (
  raw: Buffer,
  maxDecompressedBytes: number,
): Buffer => {
  try {
    return gunzipSync(raw, { maxOutputLength: maxDecompressedBytes });
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      (error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE'
    ) {
      throw new Error(
        `数据库解压体积超限（>${maxDecompressedBytes} 字节）`,
      );
    }
    throw error;
  }
};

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
 * @param limits 体积限制
 * @returns 下载结果
 */
export const downloadGeoIpDatabase = async (
  url: string,
  timeoutMs = GEOIP_DOWNLOAD_TIMEOUT_MS,
  limits: Partial<GeoIpDownloadLimits> = {},
): Promise<GeoIpDownloadResult> => {
  const maxCompressedBytes =
    limits.maxCompressedBytes ?? DEFAULT_MAX_COMPRESSED_BYTES;
  const maxDecompressedBytes =
    limits.maxDecompressedBytes ?? DEFAULT_MAX_DECOMPRESSED_BYTES;
  const response = await axios.get<ArrayBuffer>(url, {
    responseType: 'arraybuffer',
    timeout: timeoutMs,
    maxRedirects: 5,
    maxContentLength: maxCompressedBytes,
    headers: {
      Accept:
        'application/octet-stream,application/gzip,text/csv,text/plain,*/*',
    },
  });

  const raw = Buffer.from(response.data);
  if (raw.length > maxCompressedBytes) {
    throw new Error(`数据库压缩体积异常（${raw.length} 字节）`);
  }
  const buffer = isGzip(raw)
    ? decompressGzip(raw, maxDecompressedBytes)
    : raw;
  if (buffer.length > maxDecompressedBytes) {
    throw new Error(`数据库解压体积异常（${buffer.length} 字节）`);
  }
  if (buffer.length < MIN_VALID_BYTES) {
    throw new Error(`数据库体积异常（${buffer.length} 字节）`);
  }
  const fallbackVersion = deriveVersion(
    (response.headers ?? {}) as Record<string, unknown>,
  );
  if (isMmdbBuffer(buffer)) {
    const reader = createMmdbReader(buffer);
    const database: GeoIpDatabase = {
      ranges: [],
      ranges6: [],
      version: `mmdb:${reader.metadata.databaseType}@${reader.metadata.buildEpoch}`,
      source: url,
      generatedAt: Date.now(),
      format: 'mmdb',
      mmdb: [buffer.toString('base64')],
      databaseType: reader.metadata.databaseType,
      buildEpoch: reader.metadata.buildEpoch,
      ipVersion: reader.metadata.ipVersion,
    };
    return {
      text: '',
      version: database.version || fallbackVersion,
      sizeBytes: buffer.byteLength,
      database,
    };
  }
  const text = buffer.toString('utf8');
  const parsed = parseGeoIpDatabase(text);
  if (parsed.count === 0) {
    throw new Error('数据库解析失败：未找到有效 IP 段');
  }

  return {
    text,
    version: fallbackVersion,
    sizeBytes: buffer.byteLength,
  };
};
