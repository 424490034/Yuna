import type { TrustedPluginKey } from '../external/signature';
import {
  buildMarketplaceIndexSignatureUrl,
  parseMarketplaceIndexSignature,
  verifyMarketplaceIndexSignature,
} from './indexSignature';
import { parseMarketplaceIndex } from './schema';
import { assertPublicRemoteUrl, type ResolveHost } from './urlGuard';
import type {
  MarketplaceIndexFile,
  MarketplaceSource,
  RemoteMarketplaceError,
  RemoteMarketplaceErrorCode,
} from './types';

/** 索引最大字节数 */
export const MAX_MARKETPLACE_INDEX_BYTES = 4 * 1024 * 1024;

/** 索引签名最大字节数 */
export const MAX_MARKETPLACE_SIGNATURE_BYTES = 16 * 1024;

/** 默认请求超时 */
export const DEFAULT_MARKETPLACE_TIMEOUT_MS = 15_000;

/** 索引请求错误 */
export class IndexRequestError extends Error {
  /** 错误分类 */
  readonly code: RemoteMarketplaceErrorCode;

  constructor(code: RemoteMarketplaceErrorCode, message: string) {
    super(message);
    this.name = 'IndexRequestError';
    this.code = code;
  }
}

/** 索引请求结果 */
export type MarketplaceIndexFetchResult =
  | { notModified: true }
  | {
      notModified: false;
      index: MarketplaceIndexFile;
      etag: string | null;
      /** 索引原始文本 */
      raw: string;
      /** 签名文件原始文本 */
      signature: string | null;
      /** 索引签名密钥标识 */
      signerKeyId: string | null;
    };

/** 索引请求参数 */
export interface MarketplaceIndexRequestOptions {
  /** 市场源 */
  source: MarketplaceSource;
  /** 上一次的 ETag */
  etag: string | null;
  /** 超时时间 */
  timeoutMs: number;
  /** 可注入的 fetch */
  fetchImpl: typeof fetch;
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
  /** 是否允许未签名索引（仅测试或迁移场景） */
  allowUnsignedIndex?: boolean;
  /** 可注入的主机解析 */
  resolveHost?: ResolveHost;
  /** 可注入时间源 */
  now?: () => number;
}

/** 判断是否为超时错误 */
const isTimeoutError = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === 'TimeoutError' || error.name === 'AbortError');

/** 将异常转换为可返回错误 */
export const toMarketplaceError = (
  error: unknown,
): RemoteMarketplaceError => {
  if (error instanceof IndexRequestError) {
    return { code: error.code, message: error.message };
  }
  if (isTimeoutError(error)) {
    return { code: 'timeout', message: '远程市场索引请求超时' };
  }
  return {
    code: 'network',
    message: error instanceof Error ? error.message : '远程市场索引请求失败',
  };
};

/** 读取限制大小的响应文本 */
const readBoundedText = async (
  response: Response,
  maxBytes: number,
  tooLargeMessage: string,
): Promise<string> => {
  const contentLength = response.headers.get('content-length')?.trim();
  if (contentLength && /^\d+$/.test(contentLength)) {
    if (Number(contentLength) > maxBytes) {
      throw new IndexRequestError('too-large', tooLargeMessage);
    }
  }
  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw new IndexRequestError('too-large', tooLargeMessage);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new IndexRequestError('invalid-index', '远程市场索引编码损坏');
  }
};

/** 请求签名文件，缺失时返回 null */
const fetchSignature = async (
  source: MarketplaceSource,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
): Promise<{ raw: string; parsed: ReturnType<typeof parseMarketplaceIndexSignature> } | null> => {
  const response = await fetchImpl(
    buildMarketplaceIndexSignatureUrl(source.url),
    { signal },
  );
  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    throw new IndexRequestError(
      'signature-invalid',
      `远程市场索引签名响应异常：${response.status}`,
    );
  }
  const raw = await readBoundedText(
    response,
    MAX_MARKETPLACE_SIGNATURE_BYTES,
    '远程市场索引签名超过 16 KiB',
  );
  try {
    return {
      raw,
      parsed: parseMarketplaceIndexSignature(JSON.parse(raw) as unknown),
    };
  } catch (error) {
    throw new IndexRequestError(
      'signature-invalid',
      error instanceof Error ? error.message : '远程市场索引签名损坏',
    );
  }
};

/**
 * 请求并校验远程索引
 * @param options 请求参数
 * @returns 索引内容或 304 标记
 */
export const fetchMarketplaceIndex = async ({
  source,
  etag,
  timeoutMs,
  fetchImpl,
  trustedKeys,
  allowUnsignedIndex = false,
  resolveHost,
  now = Date.now,
}: MarketplaceIndexRequestOptions): Promise<MarketplaceIndexFetchResult> => {
  try {
    await assertPublicRemoteUrl(source.url, resolveHost);
  } catch (error) {
    throw new IndexRequestError(
      'private-address',
      error instanceof Error ? error.message : '远程市场地址不可访问',
    );
  }
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = new Error('远程市场索引请求超时');
      error.name = 'TimeoutError';
      controller.abort();
      reject(error);
    }, timeoutMs);
  });

  try {
    const headers: Record<string, string> = {};
    if (etag) {
      headers['if-none-match'] = etag;
    }
    const response = await Promise.race([
      fetchImpl(source.url, { headers, signal: controller.signal }),
      deadline,
    ]);
    if (response.status === 304) {
      return { notModified: true };
    }
    if (!response.ok) {
      throw new IndexRequestError(
        'http-status',
        `远程市场索引响应异常：${response.status}`,
      );
    }
    const raw = await Promise.race([
      readBoundedText(
        response,
        MAX_MARKETPLACE_INDEX_BYTES,
        '远程市场索引超过 4 MiB',
      ),
      deadline,
    ]);
    let index: MarketplaceIndexFile;
    try {
      index = parseMarketplaceIndex(JSON.parse(raw) as unknown);
    } catch (error) {
      throw new IndexRequestError(
        'invalid-index',
        error instanceof Error ? error.message : '远程市场索引损坏',
      );
    }
    if (allowUnsignedIndex) {
      return {
        notModified: false,
        index,
        etag: response.headers.get('etag'),
        raw,
        signature: null,
        signerKeyId: null,
      };
    }
    const signature = await Promise.race([
      fetchSignature(source, fetchImpl, controller.signal),
      deadline,
    ]);
    const result = verifyMarketplaceIndexSignature({
      raw: Buffer.from(raw, 'utf8'),
      signature: signature?.parsed ?? null,
      trustedKeys,
      now: now(),
    });
    if (result.status === 'missing') {
      throw new IndexRequestError(
        'signature-missing',
        '远程市场索引缺少签名文件',
      );
    }
    if (result.status !== 'verified') {
      throw new IndexRequestError(
        result.status === 'untrusted'
          ? 'signature-untrusted'
          : 'signature-invalid',
        `远程市场索引签名校验失败：${result.error ?? result.status}`,
      );
    }
    return {
      notModified: false,
      index,
      etag: response.headers.get('etag'),
      raw,
      signature: signature?.raw ?? null,
      signerKeyId: result.keyId ?? null,
    };
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
};
