import fsp from 'node:fs/promises';
import path from 'node:path';
import type { TrustedPluginKey } from '../external/signature';
import {
  parseMarketplaceIndexSignature,
  verifyMarketplaceIndexSignature,
} from './indexSignature';
import {
  MAX_MARKETPLACE_INDEX_BYTES,
  MAX_MARKETPLACE_SIGNATURE_BYTES,
} from './indexRequest';
import { isHttpsUrl, parseMarketplaceIndex } from './schema';
import type {
  MarketplaceChannel,
  MarketplaceIndexFile,
} from './types';

/** 市场索引缓存文件名 */
export const MARKETPLACE_CACHE_FILENAME = 'marketplace-cache.json';

/** 磁盘缓存最大字节数 */
const MAX_CACHE_BYTES =
  MAX_MARKETPLACE_INDEX_BYTES + MAX_MARKETPLACE_SIGNATURE_BYTES + 64 * 1024;

/** 缓存格式版本 */
const CACHE_FORMAT = 2;

/** 磁盘缓存结构 */
export interface MarketplaceIndexCache {
  /** 缓存格式版本 */
  cacheFormat: 2;
  /** 索引地址 */
  url: string;
  /** 订阅渠道 */
  channel: MarketplaceChannel;
  /** ETag */
  etag: string | null;
  /** 抓取时间 */
  fetchedAt: number;
  /** 索引原始文本 */
  raw: string;
  /** 签名文件原始文本 */
  signature: string | null;
  /** 索引签名密钥标识 */
  signerKeyId?: string | null;
  /** 已校验索引 */
  index: MarketplaceIndexFile;
}

/** 读取缓存选项 */
export interface ReadMarketplaceCacheOptions {
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
  /** 是否允许未签名索引 */
  allowUnsignedIndex?: boolean;
  /** 当前时间 */
  now?: number;
}

/** 解析磁盘缓存 */
const parseCache = (
  value: unknown,
  options: ReadMarketplaceCacheOptions,
): MarketplaceIndexCache | null => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (
    record.cacheFormat !== CACHE_FORMAT ||
    !isHttpsUrl(record.url) ||
    (record.channel !== 'stable' && record.channel !== 'beta') ||
    (record.etag !== null && typeof record.etag !== 'string') ||
    typeof record.fetchedAt !== 'number' ||
    typeof record.raw !== 'string' ||
    (record.signature !== null && typeof record.signature !== 'string')
  ) {
    return null;
  }
  try {
    let signature = null;
    if (typeof record.signature === 'string') {
      signature = parseMarketplaceIndexSignature(
        JSON.parse(record.signature) as unknown,
      );
    }
    if (!options.allowUnsignedIndex) {
      const result = verifyMarketplaceIndexSignature({
        raw: Buffer.from(record.raw, 'utf8'),
        signature,
        trustedKeys: options.trustedKeys,
        now: options.now,
      });
      if (result.status !== 'verified') {
        return null;
      }
    }
    return {
      cacheFormat: 2,
      url: record.url,
      channel: record.channel,
      etag: record.etag,
      fetchedAt: record.fetchedAt,
      raw: record.raw,
      signature: record.signature,
      signerKeyId: signature?.keyId ?? null,
      index: parseMarketplaceIndex(JSON.parse(record.raw) as unknown),
    };
  } catch {
    return null;
  }
};

/**
 * 读取磁盘缓存
 * @param cachePath 缓存路径
 * @param options 读取选项
 * @returns 合法缓存，损坏、未签名或验签失败时返回 null
 */
export const readMarketplaceCache = async (
  cachePath: string,
  options: ReadMarketplaceCacheOptions,
): Promise<MarketplaceIndexCache | null> => {
  try {
    const stat = await fsp.stat(cachePath);
    if (stat.size > MAX_CACHE_BYTES) {
      return null;
    }
    const raw = await fsp.readFile(cachePath, 'utf8');
    if (Buffer.byteLength(raw, 'utf8') > MAX_CACHE_BYTES) {
      return null;
    }
    return parseCache(JSON.parse(raw) as unknown, options);
  } catch {
    return null;
  }
};

/**
 * 原子写入磁盘缓存
 * @param cachePath 缓存路径
 * @param cache 缓存内容
 */
export const writeMarketplaceCache = async (
  cachePath: string,
  cache: MarketplaceIndexCache,
): Promise<void> => {
  try {
    await fsp.mkdir(path.dirname(cachePath), { recursive: true });
    const temporaryPath = `${cachePath}.tmp`;
    await fsp.writeFile(temporaryPath, JSON.stringify(cache), 'utf8');
    await fsp.rename(temporaryPath, cachePath);
  } catch {
    // 缓存写入失败不影响内存中的 last-good
  }
};
