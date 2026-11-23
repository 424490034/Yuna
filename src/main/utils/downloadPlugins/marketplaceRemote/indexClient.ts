import path from 'node:path';
import { resolveExternalPluginBaseDir } from '../external/recordStore';
import {
  loadTrustedPluginKeys,
  type TrustedPluginKey,
} from '../external/signature';
import {
  MARKETPLACE_CACHE_FILENAME,
  readMarketplaceCache,
  writeMarketplaceCache,
  type MarketplaceIndexCache,
} from './indexCache';
import {
  DEFAULT_MARKETPLACE_TIMEOUT_MS,
  IndexRequestError,
  fetchMarketplaceIndex,
  toMarketplaceError,
} from './indexRequest';
import { readMarketplaceSource } from './sourceStore';
import { isHttpsUrl } from './schema';
import { evaluateIndexSigner } from './publisherTrust';
import type { ResolveHost } from './urlGuard';
import type {
  MarketplaceIndexState,
  MarketplaceSource,
  RemoteMarketplaceError,
} from './types';

/** 默认缓存有效期 */
export const DEFAULT_MARKETPLACE_TTL_MS = 6 * 60 * 60 * 1000;

/** 索引客户端参数 */
export interface MarketplaceIndexClientOptions {
  /** 插件数据根目录 */
  baseDir?: string;
  /** 缓存有效期 */
  ttlMs?: number;
  /** 请求超时 */
  timeoutMs?: number;
  /** 可注入的 fetch */
  fetchImpl?: typeof fetch;
  /** 可注入时间源 */
  now?: () => number;
  /** 可信公钥 */
  trustedKeys?: TrustedPluginKey[];
  /** 是否允许未签名索引（仅测试或迁移场景） */
  allowUnsignedIndex?: boolean;
  /** 可注入的主机解析 */
  resolveHost?: ResolveHost;
}

/** 索引提供者 */
export interface MarketplaceIndexProvider {
  /** 读取索引，过期时刷新 */
  load(): Promise<MarketplaceIndexState>;
  /** 强制刷新索引 */
  refresh(): Promise<MarketplaceIndexState>;
}

/** 远程市场索引客户端 */
export class MarketplaceIndexClient implements MarketplaceIndexProvider {
  private readonly baseDir: string;
  private readonly cachePath: string;
  private readonly ttlMs: number;
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => number;
  private readonly trustedKeys: TrustedPluginKey[];
  private readonly allowUnsignedIndex: boolean;
  private readonly resolveHost?: ResolveHost;
  private cache: MarketplaceIndexCache | null = null;
  private cacheLoaded = false;
  private inflight: Promise<MarketplaceIndexState> | null = null;

  constructor(options: MarketplaceIndexClientOptions = {}) {
    this.baseDir = options.baseDir ?? resolveExternalPluginBaseDir();
    this.cachePath = path.join(this.baseDir, MARKETPLACE_CACHE_FILENAME);
    this.ttlMs = options.ttlMs ?? DEFAULT_MARKETPLACE_TTL_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_MARKETPLACE_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? Date.now;
    this.trustedKeys = options.trustedKeys ?? loadTrustedPluginKeys();
    this.allowUnsignedIndex = options.allowUnsignedIndex ?? false;
    this.resolveHost = options.resolveHost;
  }

  /** 读取索引，缓存有效时直接返回 */
  async load(): Promise<MarketplaceIndexState> {
    const source = await readMarketplaceSource(this.baseDir);
    if (!source) {
      return this.buildState(null, null, null, false, null);
    }
    if (!isHttpsUrl(source.url)) {
      return this.buildState(
        source,
        null,
        this.error('not-https', '市场源地址必须使用 HTTPS'),
        false,
        null,
      );
    }
    await this.ensureCacheLoaded();
    if (this.isCacheFresh(source)) {
      return this.buildState(
        source,
        this.cache?.index ?? null,
        null,
        true,
        this.cache?.fetchedAt ?? null,
      );
    }
    return this.refresh();
  }

  /** 强制刷新索引 */
  refresh(): Promise<MarketplaceIndexState> {
    this.inflight ??= this.doRefresh().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  /** 执行刷新 */
  private async doRefresh(): Promise<MarketplaceIndexState> {
    const source = await readMarketplaceSource(this.baseDir);
    if (!source) {
      return this.buildState(null, null, null, false, null);
    }
    if (!isHttpsUrl(source.url)) {
      return this.buildState(
        source,
        null,
        this.error('not-https', '市场源地址必须使用 HTTPS'),
        false,
        null,
      );
    }
    await this.ensureCacheLoaded();
    const lastGood =
      this.cache && this.cache.url === source.url ? this.cache.index : null;
    try {
      const fetched = await fetchMarketplaceIndex({
        source,
        etag:
          this.cache && this.cache.url === source.url
            ? this.cache.etag
            : null,
        timeoutMs: this.timeoutMs,
        fetchImpl: this.fetchImpl,
        trustedKeys: this.trustedKeys,
        allowUnsignedIndex: this.allowUnsignedIndex,
        resolveHost: this.resolveHost,
        now: this.now,
      });
      if (fetched.notModified) {
        if (!this.cache || this.cache.url !== source.url) {
          throw new Error('远程市场索引返回 304 但没有可用缓存');
        }
        this.cache = { ...this.cache, fetchedAt: this.now() };
        await writeMarketplaceCache(this.cachePath, this.cache);
        return this.buildState(
          source,
          this.cache.index,
          null,
          true,
          this.cache.fetchedAt,
        );
      }
      const previousSequence =
        this.cache && this.cache.url === source.url
          ? this.cache.index.sequence
          : undefined;
      if (
        previousSequence !== undefined &&
        fetched.index.sequence !== undefined &&
        fetched.index.sequence < previousSequence
      ) {
        throw new IndexRequestError(
          'index-rollback',
          '远程市场索引序号低于本地快照，已拒绝降级',
        );
      }
      const previousSignerKeyId =
        this.cache && this.cache.url === source.url
          ? (this.cache.signerKeyId ?? null)
          : null;
      const signerTransition = evaluateIndexSigner(
        previousSignerKeyId,
        fetched.signerKeyId,
      );
      if (signerTransition.status === 'changed') {
        throw new IndexRequestError(
          'publisher-untrusted',
          `远程市场索引签名者已变更：${signerTransition.from} → ${signerTransition.to}`,
        );
      }
      this.cache = {
        cacheFormat: 2,
        url: source.url,
        channel: source.channel,
        etag: fetched.etag,
        fetchedAt: this.now(),
        raw: fetched.raw,
        signature: fetched.signature,
        signerKeyId: fetched.signerKeyId,
        index: fetched.index,
      };
      await writeMarketplaceCache(this.cachePath, this.cache);
      return this.buildState(
        source,
        fetched.index,
        null,
        false,
        this.cache.fetchedAt,
      );
    } catch (error) {
      return this.buildState(
        source,
        lastGood,
        toMarketplaceError(error),
        true,
        this.cache?.fetchedAt ?? null,
      );
    }
  }

  /** 判断缓存是否有效 */
  private isCacheFresh(source: MarketplaceSource): boolean {
    return Boolean(
      this.cache &&
        this.cache.url === source.url &&
        this.now() - this.cache.fetchedAt < this.ttlMs,
    );
  }

  /** 构造索引状态 */
  private buildState(
    source: MarketplaceSource | null,
    index: MarketplaceIndexState['index'],
    failure: RemoteMarketplaceError | null,
    cached: boolean,
    fetchedAt: number | null,
  ): MarketplaceIndexState {
    let status: MarketplaceIndexState['status'];
    if (!source) {
      status = 'unconfigured';
    } else if (index) {
      status = failure ? 'stale' : 'ready';
    } else {
      status = 'error';
    }
    return {
      status,
      source,
      index,
      error: failure,
      cached,
      fetchedAt: index ? fetchedAt : null,
    };
  }

  /** 读取磁盘缓存 */
  private async ensureCacheLoaded(): Promise<void> {
    if (this.cacheLoaded) {
      return;
    }
    this.cacheLoaded = true;
    this.cache = await readMarketplaceCache(this.cachePath, {
      trustedKeys: this.trustedKeys,
      allowUnsignedIndex: this.allowUnsignedIndex,
      now: this.now(),
    });
  }

  /** 构造错误 */
  private error(
    code: RemoteMarketplaceError['code'],
    message: string,
  ): RemoteMarketplaceError {
    return { code, message };
  }
}
