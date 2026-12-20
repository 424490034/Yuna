import { deadline } from '@deepseek-ai/dsh-timeout';
import * as z from 'zod';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { dynamicLogCreate } from '../../../../logger';

const aiToolLogger = dynamicLogCreate('ai-tool');
import {
  htmlToMarkdown,
  markdownToText,
  truncateText,
  type ExtractMode,
} from '../utils/webFetchUtils';
import { detectBotWall } from './botWallCore';
import { createBotWallError } from './botWallError';
import { renderHtmlWithBrowser } from '../../websearch/jsRenderHost';
import { extractWithReaderChain } from './readerPipeline';
import {
  REMOTE_READER_MAX_MS,
  type ReaderAttempt,
  type ReaderMethod,
} from './readerChainCore';
import { readHtmlStreaming } from './streamingHtmlFetch';
import { extractHtmlOffMain } from './webExtractWorkerClient';
import {
  DEFAULT_CACHE_TTL_MINUTES,
  DEFAULT_TIMEOUT_SECONDS,
  navigationHeaders,
  normalizeCacheKey,
  readCache,
  readResponseText,
  resolveCacheTtlMs,
  resolveFetchUserAgent,
  writeCache,
  type CacheEntry,
} from '../utils/webShared';
import { fetchWithSsrFGuard, SsrFBlockedError } from '../utils/fetchGuard';
import { wrapExternalContent, wrapWebContent } from '../utils/externalContent';
import { retryAsync, createCircuitBreaker } from '../../../infra';
import {
  parseUrlReadTarget,
  sliceUrlBody,
  type UrlReadSelector,
} from './urlReadSelectorCore';
import { resolveFeedContent } from './feedFetch';
import { getRequestContext } from '../../../../aiRuntime/core/requestContext';
import { spillToolText } from '../../../../aiRuntime/ide/chat/dshSpillOutput';

// Inline normalizeSecretInput since we don't want to depend on v2/config/env-vars heavily if it changes.
function normalizeSecretInput(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  return value.trim();
}

const EXTRACT_MODES = ['markdown', 'text'] as const;

const DEFAULT_FETCH_MAX_CHARS = 50_000;
// 流式提取正文内部上限：高于最终预算，避免提前停止影响反爬/订阅识别
const STREAMING_HTML_MAX_TEXT_CHARS = 1_000_000;
const DEFAULT_FETCH_MAX_RESPONSE_BYTES = 2_000_000;
const FETCH_MAX_RESPONSE_BYTES_MIN = 32_000;
const FETCH_MAX_RESPONSE_BYTES_MAX = 10_000_000;
const DEFAULT_FETCH_MAX_REDIRECTS = 3;
const DEFAULT_ERROR_MAX_CHARS = 4_000;
const DEFAULT_ERROR_MAX_BYTES = 64_000;
const DEFAULT_FIRECRAWL_BASE_URL = 'https://api.firecrawl.dev';
const DEFAULT_FIRECRAWL_MAX_AGE_MS = 172_800_000;

const FETCH_CACHE = new Map<string, CacheEntry<Record<string, unknown>>>();

/**
 * 全局熔断器实例，用于保护外部 URL 请求
 * 配置：失败阈值 5 次，成功阈值 3 次，重置超时 60 秒
 */
const WEB_FETCH_CIRCUIT_BREAKER = createCircuitBreaker({
  failureThreshold: 5,
  successThreshold: 3,
  resetTimeout: 60000,
});

export const webFetchSchema = z.object({
  url: z
    .string()
    .describe(
      'HTTP or HTTPS URL to fetch. Optional line selectors apply to the fetched body: :raw, :N, :N-M, :N+M, :N,M, :-N, :tail, :tail-N, and combinations like :raw:10-20.',
    ),
  extractMode: z.enum(EXTRACT_MODES).describe('Extraction mode ("markdown" or "text"). Default: "markdown"').optional(),
  maxChars: z.number().describe('Maximum characters to return (truncates when exceeded).').optional(),
  timeoutSeconds: z.number().describe('Timeout in seconds. Default: 30').optional(),
  maxRedirects: z.number().describe('Maximum redirects to follow. Default: 3').optional(),
  maxResponseBytes: z.number().describe('Maximum response bytes to read. Default: 2,000,000').optional(),
  cacheTtlMinutes: z.number().describe('Cache TTL in minutes. Default: 15 (0 disables cache)').optional(),
  readability: z.boolean().describe('Whether to use Readability extraction for HTML. Default: true').optional(),
  siteReaders: z.boolean().describe('Whether to use site-specific readers (Reddit/docs/SEC). Default: true').optional(),
  userAgent: z.string().describe('Override User-Agent header').optional(),
  firecrawl: z
    .object({
      enabled: z.boolean().optional(),
      apiKey: z.string().optional(),
      baseUrl: z.string().optional(),
      onlyMainContent: z.boolean().optional(),
      maxAgeMs: z.number().optional(),
      proxy: z.enum(['auto', 'basic', 'stealth']).optional(),
      storeInCache: z.boolean().optional(),
      timeoutSeconds: z.number().optional(),
    })
    .describe('Optional Firecrawl settings (defaults to env FIRECRAWL_API_KEY)')
    .optional(),
});

// info WebFetch 工具参数类型
export type WebFetchParams = z.infer<typeof webFetchSchema>;

// info WebFetch 工具：从 URL 获取并提取可读内容
export const webFetchTool: AnyAgentTool<WebFetchParams> = {
  name: 'webFetch',
  description:
    'Fetch and extract readable content from a URL (HTML → markdown/text). Use for lightweight page access without browser automation.',
  parameters: webFetchSchema,
  execute: async (params: WebFetchParams) => {
    const {
      url,
      extractMode = 'markdown',
      maxChars,
      timeoutSeconds,
      maxRedirects,
      maxResponseBytes,
      cacheTtlMinutes,
      readability,
      siteReaders,
      userAgent,
      firecrawl,
    } = params;
    // Configuration from Env
    const firecrawlApiKey = normalizeSecretInput(process.env.FIRECRAWL_API_KEY);
    const firecrawlBaseUrl =
      process.env.FIRECRAWL_BASE_URL || DEFAULT_FIRECRAWL_BASE_URL;
    const firecrawlEnabled =
      typeof firecrawl?.enabled === 'boolean'
        ? firecrawl.enabled
        : Boolean(firecrawl?.apiKey?.trim() || firecrawlApiKey);
    const resolvedFirecrawlApiKey =
      normalizeSecretInput(firecrawl?.apiKey) || firecrawlApiKey;
    const resolvedFirecrawlBaseUrl =
      typeof firecrawl?.baseUrl === 'string' && firecrawl.baseUrl.trim()
        ? firecrawl.baseUrl.trim()
        : firecrawlBaseUrl;

    // Hardcoded defaults for now, could be configurable later
    const resolvedMaxResponseBytes =
      typeof maxResponseBytes === 'number' && Number.isFinite(maxResponseBytes)
        ? Math.min(
            FETCH_MAX_RESPONSE_BYTES_MAX,
            Math.max(
              FETCH_MAX_RESPONSE_BYTES_MIN,
              Math.floor(maxResponseBytes),
            ),
          )
        : DEFAULT_FETCH_MAX_RESPONSE_BYTES;
    const resolvedMaxRedirects =
      typeof maxRedirects === 'number' && Number.isFinite(maxRedirects)
        ? Math.max(0, Math.floor(maxRedirects))
        : DEFAULT_FETCH_MAX_REDIRECTS;
    const resolvedTimeoutSeconds =
      typeof timeoutSeconds === 'number' && Number.isFinite(timeoutSeconds)
        ? Math.max(1, Math.floor(timeoutSeconds))
        : DEFAULT_TIMEOUT_SECONDS;
    const cacheTtlMs = resolveCacheTtlMs(
      cacheTtlMinutes,
      DEFAULT_CACHE_TTL_MINUTES,
    );
    // 动态 UA：显式覆盖优先，否则按发布节奏推导当前 Chrome 稳定版
    const resolvedUserAgent = resolveFetchUserAgent(userAgent);
    const readabilityEnabled =
      typeof readability === 'boolean' ? readability : true;
    // 站点特化规则默认开启，可显式关闭
    const siteReadersEnabled =
      typeof siteReaders === 'boolean' ? siteReaders : true;

    // info URL 尾部选择器：先拆出正文目标，再按行范围/原始模式切片
    const target = parseUrlReadTarget(url);
    if (!target) {
      throw new Error('Invalid URL: the URL is empty.');
    }

    const result = await runWebFetch({
      url: target.url,
      selector: target.selector,
      extractMode,
      maxChars: resolveMaxChars(
        maxChars,
        DEFAULT_FETCH_MAX_CHARS,
        DEFAULT_FETCH_MAX_CHARS,
      ), // Cap at default max for safety
      maxResponseBytes: resolvedMaxResponseBytes,
      maxRedirects: resolvedMaxRedirects,
      timeoutSeconds: resolvedTimeoutSeconds,
      cacheTtlMs,
      userAgent: resolvedUserAgent,
      readabilityEnabled,
      siteReadersEnabled,
      firecrawlEnabled,
      firecrawlApiKey: resolvedFirecrawlApiKey,
      firecrawlBaseUrl: resolvedFirecrawlBaseUrl,
      firecrawlOnlyMainContent:
        typeof firecrawl?.onlyMainContent === 'boolean'
          ? firecrawl.onlyMainContent
          : true,
      firecrawlMaxAgeMs:
        typeof firecrawl?.maxAgeMs === 'number' &&
        Number.isFinite(firecrawl.maxAgeMs)
          ? Math.max(0, Math.floor(firecrawl.maxAgeMs))
          : DEFAULT_FIRECRAWL_MAX_AGE_MS,
      firecrawlProxy: (firecrawl?.proxy ?? 'auto') as
        | 'auto'
        | 'basic'
        | 'stealth',
      firecrawlStoreInCache:
        typeof firecrawl?.storeInCache === 'boolean'
          ? firecrawl.storeInCache
          : true,
      firecrawlTimeoutSeconds:
        typeof firecrawl?.timeoutSeconds === 'number' &&
        Number.isFinite(firecrawl.timeoutSeconds)
          ? Math.max(1, Math.floor(firecrawl.timeoutSeconds))
          : resolvedTimeoutSeconds,
    });

    return result;
  },
};

// info Firecrawl 运行时参数类型
type FirecrawlRuntimeParams = {
  firecrawlEnabled: boolean;
  firecrawlApiKey?: string;
  firecrawlBaseUrl: string;
  firecrawlOnlyMainContent: boolean;
  firecrawlMaxAgeMs: number;
  firecrawlProxy: 'auto' | 'basic' | 'stealth';
  firecrawlStoreInCache: boolean;
  firecrawlTimeoutSeconds: number;
};

type WebFetchRuntimeParams = FirecrawlRuntimeParams & {
  url: string;
  selector: UrlReadSelector;
  extractMode: ExtractMode;
  maxChars: number;
  maxResponseBytes: number;
  maxRedirects: number;
  timeoutSeconds: number;
  cacheTtlMs: number;
  userAgent: string;
  readabilityEnabled: boolean;
  siteReadersEnabled: boolean;
};

function resolveMaxChars(
  value: unknown,
  fallback: number,
  cap: number,
): number {
  const parsed =
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  const clamped = Math.max(100, Math.floor(parsed));
  return Math.min(clamped, cap);
}

function looksLikeHtml(value: string): boolean {
  const trimmed = value.trimStart();
  if (!trimmed) {
    return false;
  }
  const head = trimmed.slice(0, 256).toLowerCase();
  return head.startsWith('<!doctype html') || head.startsWith('<html');
}

function formatWebFetchErrorDetail(params: {
  detail: string;
  contentType?: string | null;
  maxChars: number;
}): string {
  const { detail, contentType, maxChars } = params;
  if (!detail) {
    return '';
  }
  let text = detail;
  const contentTypeLower = contentType?.toLowerCase();
  if (contentTypeLower?.includes('text/html') || looksLikeHtml(detail)) {
    const rendered = htmlToMarkdown(detail);
    const withTitle = rendered.title
      ? `${rendered.title}\n${rendered.text}`
      : rendered.text;
    text = markdownToText(withTitle);
  }
  const truncated = truncateText(text.trim(), maxChars);
  return truncated.text;
}

function redactUrlForDebugLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    return parsed.pathname && parsed.pathname !== '/'
      ? `${parsed.origin}/...`
      : parsed.origin;
  } catch {
    return '[invalid-url]';
  }
}

const WEB_FETCH_WRAPPER_WITH_WARNING_OVERHEAD = wrapWebContent(
  '',
  'web_fetch',
).length;
const WEB_FETCH_WRAPPER_NO_WARNING_OVERHEAD = wrapExternalContent('', {
  source: 'web_fetch',
  includeWarning: false,
}).length;

function wrapWebFetchContent(
  value: string,
  maxChars: number,
): {
  text: string;
  truncated: boolean;
  rawLength: number;
  wrappedLength: number;
} {
  if (maxChars <= 0) {
    return { text: '', truncated: true, rawLength: 0, wrappedLength: 0 };
  }
  const includeWarning = maxChars >= WEB_FETCH_WRAPPER_WITH_WARNING_OVERHEAD;
  const wrapperOverhead = includeWarning
    ? WEB_FETCH_WRAPPER_WITH_WARNING_OVERHEAD
    : WEB_FETCH_WRAPPER_NO_WARNING_OVERHEAD;
  if (wrapperOverhead > maxChars) {
    const minimal = includeWarning
      ? wrapWebContent('', 'web_fetch')
      : wrapExternalContent('', { source: 'web_fetch', includeWarning: false });
    const truncatedWrapper = truncateText(minimal, maxChars);
    return {
      text: truncatedWrapper.text,
      truncated: true,
      rawLength: 0,
      wrappedLength: truncatedWrapper.text.length,
    };
  }
  const maxInner = Math.max(0, maxChars - wrapperOverhead);
  let truncated = truncateText(value, maxInner);
  let wrappedText = includeWarning
    ? wrapWebContent(truncated.text, 'web_fetch')
    : wrapExternalContent(truncated.text, {
        source: 'web_fetch',
        includeWarning: false,
      });

  if (wrappedText.length > maxChars) {
    const excess = wrappedText.length - maxChars;
    const adjustedMaxInner = Math.max(0, maxInner - excess);
    truncated = truncateText(value, adjustedMaxInner);
    wrappedText = includeWarning
      ? wrapWebContent(truncated.text, 'web_fetch')
      : wrapExternalContent(truncated.text, {
          source: 'web_fetch',
          includeWarning: false,
        });
  }

  return {
    text: wrappedText,
    truncated: truncated.truncated,
    rawLength: truncated.text.length,
    wrappedLength: wrappedText.length,
  };
}

function wrapWebFetchField(value: string | undefined): string | undefined {
  if (!value) {
    return value;
  }
  return wrapExternalContent(value, {
    source: 'web_fetch',
    includeWarning: false,
  });
}

/** 被截断的网页正文保存完整副本并附回读提示 */
async function attachWebFetchSpill(
  fullText: string,
  wrapped: ReturnType<typeof wrapWebFetchContent>,
): Promise<ReturnType<typeof wrapWebFetchContent>> {
  if (!wrapped.truncated || !fullText) {
    return wrapped;
  }
  try {
    const context = getRequestContext();
    const conversationId = context?.conversationId;
    const threadId = context?.threadId;
    const sessionId = typeof conversationId === 'string' && conversationId
      ? conversationId
      : typeof threadId === 'string' && threadId
        ? threadId
        : 'web-fetch';
    const spilled = await spillToolText({ sessionId, toolName: 'web-fetch', content: fullText });
    const text = `${wrapped.text}\n\n${spilled.notice}`;
    return { ...wrapped, text, wrappedLength: text.length };
  } catch {
    // info 外置失败保留原有截断结果，不阻断网页读取
    return wrapped;
  }
}

async function buildFirecrawlWebFetchPayload(params: {
  firecrawl: Awaited<ReturnType<typeof fetchFirecrawlContent>>;
  rawUrl: string;
  finalUrlFallback: string;
  statusFallback: number;
  extractMode: ExtractMode;
  selector: UrlReadSelector;
  maxChars: number;
  tookMs: number;
}): Promise<Record<string, unknown>> {
  // info Firecrawl 返回已抽取正文；行范围选择器在包裹前统一切片
  const sliced = sliceUrlBody(params.firecrawl.text, params.selector);
  const wrapped = await attachWebFetchSpill(
    sliced.text,
    wrapWebFetchContent(sliced.text, params.maxChars),
  );
  const wrappedTitle = params.firecrawl.title
    ? wrapWebFetchField(params.firecrawl.title)
    : undefined;
  return {
    url: params.rawUrl, // Keep raw for tool chaining
    finalUrl: params.firecrawl.finalUrl || params.finalUrlFallback, // Keep raw
    status: params.firecrawl.status ?? params.statusFallback,
    contentType: 'text/markdown', // Protocol metadata, don't wrap
    title: wrappedTitle,
    extractMode: params.extractMode,
    extractor: 'firecrawl',
    externalContent: {
      untrusted: true,
      source: 'web_fetch',
      wrapped: true,
    },
    truncated: wrapped.truncated,
    length: wrapped.wrappedLength,
    rawLength: wrapped.rawLength, // Actual content length, not wrapped
    wrappedLength: wrapped.wrappedLength,
    fetchedAt: new Date().toISOString(),
    tookMs: params.tookMs,
    text: wrapped.text,
    warning: wrapWebFetchField(params.firecrawl.warning),
  };
}

function normalizeContentType(
  value: string | null | undefined,
): string | undefined {
  if (!value) {
    return undefined;
  }
  const [raw] = value.split(';');
  const trimmed = raw?.trim();
  return trimmed || undefined;
}

// 把 Fetch Headers 转为识别器使用的普通对象
function headersToRecord(headers: Headers): Record<string, string> {
  const record: Record<string, string> = {};
  headers.forEach((value, key) => {
    record[key] = value;
  });
  return record;
}

// reader 提取方法对外展示名称
const READER_METHOD_LABELS: Record<ReaderMethod, string> = {
  site: 'site-reader',
  readability: 'readability',
  firecrawl: 'firecrawl',
  fullpage: 'full-page',
  basic: 'raw-html',
  plain: 'plain-text',
};

// 合并 firecrawl 尝试记录到本地回退链：成功时截断其后的本地尝试，失败时保留兜底级
function withFirecrawlAttempt(
  attempts: ReaderAttempt[],
  ok: boolean,
  chars: number,
): ReaderAttempt[] {
  const firecrawlAttempt: ReaderAttempt = {
    method: 'firecrawl',
    ok,
    reason: ok ? 'ok' : 'empty',
    chars,
  };
  const boundary = attempts.findIndex(
    (item) => item.method === 'basic' || item.method === 'plain',
  );
  if (boundary < 0) {
    return [...attempts, firecrawlAttempt];
  }
  if (ok) {
    return [...attempts.slice(0, boundary), firecrawlAttempt];
  }
  return [
    ...attempts.slice(0, boundary),
    firecrawlAttempt,
    ...attempts.slice(boundary),
  ];
}

function resolveFirecrawlEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (!trimmed) {
    return `${DEFAULT_FIRECRAWL_BASE_URL}/v2/scrape`;
  }
  try {
    const url = new URL(trimmed);
    if (url.pathname && url.pathname !== '/') {
      return url.toString();
    }
    url.pathname = '/v2/scrape';
    return url.toString();
  } catch {
    return `${DEFAULT_FIRECRAWL_BASE_URL}/v2/scrape`;
  }
}

export async function fetchFirecrawlContent(params: {
  url: string;
  extractMode: ExtractMode;
  apiKey: string;
  baseUrl: string;
  onlyMainContent: boolean;
  maxAgeMs: number;
  proxy: 'auto' | 'basic' | 'stealth';
  storeInCache: boolean;
  timeoutSeconds: number;
  // 上层预算中止信号（用于远端超时有界）
  signal?: AbortSignal;
}): Promise<{
  text: string;
  title?: string;
  finalUrl?: string;
  status?: number;
  warning?: string;
}> {
  const endpoint = resolveFirecrawlEndpoint(params.baseUrl);
  const body: Record<string, unknown> = {
    url: params.url,
    formats: ['markdown'],
    onlyMainContent: params.onlyMainContent,
    timeout: params.timeoutSeconds * 1000,
    maxAge: params.maxAgeMs,
    proxy: params.proxy,
    storeInCache: params.storeInCache,
  };

  // 使用熔断器保护 Firecrawl API 调用
  return WEB_FETCH_CIRCUIT_BREAKER.execute(async () => {
    // 使用重试机制，最多 3 次重试，指数退避策略
    return retryAsync(
      async () => {
        const requestDeadline = deadline(
          params.signal,
          params.timeoutSeconds * 1000,
          'WEB_FETCH_TIMEOUT',
        );
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${params.apiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify(body),
            signal: requestDeadline.signal,
          });

          const payload = (await res.json()) as {
            success?: boolean;
            data?: {
              markdown?: string;
              content?: string;
              metadata?: {
                title?: string;
                sourceURL?: string;
                statusCode?: number;
              };
            };
            warning?: string;
            error?: string;
          };

          if (!res.ok || payload?.success === false) {
            const detail = payload?.error ?? '';
            throw new Error(
              `Firecrawl fetch failed (${res.status}): ${wrapWebContent(detail || res.statusText, 'web_fetch')}`.trim(),
            );
          }

          const data = payload?.data ?? {};
          const rawText =
            typeof data.markdown === 'string'
              ? data.markdown
              : typeof data.content === 'string'
                ? data.content
                : '';
          const text =
            params.extractMode === 'text' ? markdownToText(rawText) : rawText;
          return {
            text,
            title: data.metadata?.title,
            finalUrl: data.metadata?.sourceURL,
            status: data.metadata?.statusCode,
            warning: payload?.warning,
          };
        } finally {
          requestDeadline[Symbol.dispose]();
        }
      },
      {
        attempts: 3,
        minDelayMs: 500,
        maxDelayMs: 10000,
        jitter: 0.1,
        // 预算中止后不再重试，避免拖长远端超时
        shouldRetry: () => !params.signal?.aborted,
        onRetry: (info) => {
          aiToolLogger.debug(
            `[web-fetch] Firecrawl retry attempt ${info.attempt}/${info.maxAttempts} after ${info.delayMs}ms, error: ${info.err instanceof Error ? info.err.message : String(info.err)}`,
          );
        },
      },
    );
  });
}

function toFirecrawlContentParams(
  params: FirecrawlRuntimeParams & { url: string; extractMode: ExtractMode },
): Parameters<typeof fetchFirecrawlContent>[0] | null {
  if (!params.firecrawlEnabled || !params.firecrawlApiKey) {
    return null;
  }
  return {
    url: params.url,
    extractMode: params.extractMode,
    apiKey: params.firecrawlApiKey,
    baseUrl: params.firecrawlBaseUrl,
    onlyMainContent: params.firecrawlOnlyMainContent,
    maxAgeMs: params.firecrawlMaxAgeMs,
    proxy: params.firecrawlProxy,
    storeInCache: params.firecrawlStoreInCache,
    // 远端单次预算封顶，避免挂起端点耗尽整条 reader 链
    timeoutSeconds: Math.min(
      params.firecrawlTimeoutSeconds,
      REMOTE_READER_MAX_MS / 1000,
    ),
  };
}

async function maybeFetchFirecrawlWebFetchPayload(
  params: WebFetchRuntimeParams & {
    urlToFetch: string;
    finalUrlFallback: string;
    statusFallback: number;
    cacheKey: string;
    tookMs: number;
  },
): Promise<Record<string, unknown> | null> {
  const firecrawlParams = toFirecrawlContentParams({
    ...params,
    url: params.urlToFetch,
    extractMode: params.extractMode,
  });
  if (!firecrawlParams) {
    return null;
  }

  const firecrawl = await fetchFirecrawlContent(firecrawlParams);
  const payload = await buildFirecrawlWebFetchPayload({
    firecrawl,
    rawUrl: params.url,
    finalUrlFallback: params.finalUrlFallback,
    statusFallback: params.statusFallback,
    extractMode: params.extractMode,
    selector: params.selector,
    maxChars: params.maxChars,
    tookMs: params.tookMs,
  });
  writeCache(FETCH_CACHE, params.cacheKey, payload, params.cacheTtlMs);
  return payload;
}

async function runWebFetch(
  params: WebFetchRuntimeParams,
): Promise<Record<string, unknown>> {
  const cacheKey = normalizeCacheKey(
    `fetch:${params.url}:${params.extractMode}:${params.maxChars}:${JSON.stringify(params.selector)}`,
  );
  const cached = readCache(FETCH_CACHE, cacheKey);
  if (cached) {
    return { ...cached.value, cached: true };
  }

  // 预处理 URL：自动添加 https:// 前缀（如果缺少协议）
  let normalizedUrl = params.url.trim();
  if (
    !normalizedUrl.toLowerCase().startsWith('http://') &&
    !normalizedUrl.toLowerCase().startsWith('https://')
  ) {
    normalizedUrl = `https://${normalizedUrl}`;
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(normalizedUrl);
  } catch {
    throw new Error(
      `Invalid URL: ${params.url}. URL must be a valid HTTP or HTTPS URL.`,
    );
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error(
      `Invalid URL protocol: ${parsedUrl.protocol}. URL must be HTTP or HTTPS.`,
    );
  }

  // 使用规范化后的 URL
  const urlToFetch = parsedUrl.toString();

  const start = Date.now();
  let res: Response;
  let release: (() => Promise<void>) | null = null;
  let finalUrl = urlToFetch;

  // 使用熔断器保护外部 URL 请求
  try {
    const result = await WEB_FETCH_CIRCUIT_BREAKER.execute(async () => {
      // 使用重试机制，最多 3 次重试，指数退避策略
      return retryAsync(
        async () => {
          const fetchResult = await fetchWithSsrFGuard({
            url: urlToFetch,
            maxRedirects: params.maxRedirects,
            timeoutMs: params.timeoutSeconds * 1000,
            init: {
              headers: {
                Accept: 'text/markdown, text/html;q=0.9, */*;q=0.1',
                'User-Agent': params.userAgent,
                'Accept-Language': 'en-US,en;q=0.9',
                ...navigationHeaders(params.userAgent),
              },
            },
          });
          return fetchResult;
        },
        {
          attempts: 3,
          minDelayMs: 500,
          maxDelayMs: 10000,
          jitter: 0.1,
          onRetry: (info) => {
            aiToolLogger.debug(
              `[web-fetch] Retry attempt ${info.attempt}/${info.maxAttempts} after ${info.delayMs}ms for ${redactUrlForDebugLog(urlToFetch)}, error: ${info.err instanceof Error ? info.err.message : String(info.err)}`,
            );
          },
        },
      );
    });
    res = result.response;
    finalUrl = result.finalUrl;
    release = result.release;

    // Cloudflare Markdown for Agents — log token budget hint when present
    const markdownTokens = res.headers.get('x-markdown-tokens');
    if (markdownTokens) {
      aiToolLogger.debug(
        `[web-fetch] x-markdown-tokens: ${markdownTokens} (${redactUrlForDebugLog(finalUrl)})`,
      );
    }
  } catch (error) {
    if (error instanceof SsrFBlockedError) {
      throw error;
    }
    // 熔断器打开时记录日志
    if (error instanceof Error && error.message === 'Circuit breaker is open') {
      aiToolLogger.warn(
        `[web-fetch] Circuit breaker is open for ${redactUrlForDebugLog(params.url)}`,
      );
    }
    const payload = await maybeFetchFirecrawlWebFetchPayload({
      ...params,
      urlToFetch: finalUrl,
      finalUrlFallback: finalUrl,
      statusFallback: 200,
      cacheKey,
      tookMs: Date.now() - start,
    });
    if (payload) {
      return payload;
    }
    throw error;
  }

  try {
    if (!res.ok) {
      // Firecrawl 换源失败时继续走墙识别，避免掩盖可操作的拦截原因
      let payload: Record<string, unknown> | null = null;
      try {
        payload = await maybeFetchFirecrawlWebFetchPayload({
          ...params,
          urlToFetch: params.url,
          finalUrlFallback: finalUrl,
          statusFallback: res.status,
          cacheKey,
          tookMs: Date.now() - start,
        });
      } catch (error) {
        aiToolLogger.debug(
          `[web-fetch] Firecrawl fallback failed for ${redactUrlForDebugLog(params.url)}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      if (payload) {
        return payload;
      }
      const rawDetailResult = await readResponseText(res, {
        maxBytes: DEFAULT_ERROR_MAX_BYTES,
      });
      const rawDetail = rawDetailResult.text;
      const wall = detectBotWall({
        status: res.status,
        contentType: res.headers.get('content-type'),
        headers: headersToRecord(res.headers),
        body: rawDetail,
      });
      if (wall.blocked) {
        const rendered = await tryBrowserFetchFallback({
          url: finalUrl,
          timeoutMs: params.timeoutSeconds * 1000,
          extractMode: params.extractMode,
        });
        if (rendered) {
          const sliced = sliceUrlBody(rendered.text, params.selector);
          const wrapped = await attachWebFetchSpill(
            sliced.text,
            wrapWebFetchContent(sliced.text, params.maxChars),
          );
          const payload = {
            url: params.url,
            finalUrl: rendered.finalUrl,
            status: 200,
            contentType: 'text/html',
            title: rendered.title ? wrapWebFetchField(rendered.title) : undefined,
            extractMode: params.extractMode,
            extractor: 'browser',
            ...(params.selector.kind !== 'none' ? { readSelector: params.selector } : {}),
            ...(params.selector.kind === 'lines' || params.selector.kind === 'tail'
              ? { selectedLines: sliced.selectedLines }
              : {}),
            ...(rendered.readerAttempts ? { readerAttempts: rendered.readerAttempts } : {}),
            externalContent: { untrusted: true, source: 'web_fetch', wrapped: true },
            truncated: wrapped.truncated,
            length: wrapped.wrappedLength,
            rawLength: wrapped.rawLength,
            wrappedLength: wrapped.wrappedLength,
            fetchedAt: new Date().toISOString(),
            tookMs: Date.now() - start,
            text: wrapped.text,
            warning: undefined,
          };
          writeCache(FETCH_CACHE, cacheKey, payload, params.cacheTtlMs);
          return payload;
        }
        throw createBotWallError(wall, res.status);
      }
      const detail = formatWebFetchErrorDetail({
        detail: rawDetail,
        contentType: res.headers.get('content-type'),
        maxChars: DEFAULT_ERROR_MAX_CHARS,
      });
      const wrappedDetail = wrapWebFetchContent(
        detail || res.statusText,
        DEFAULT_ERROR_MAX_CHARS,
      );
      throw new Error(
        `Web fetch failed (${res.status}): ${wrappedDetail.text}`,
      );
    }

    const contentType =
      res.headers.get('content-type') ?? 'application/octet-stream';
    const normalizedContentType =
      normalizeContentType(contentType) ?? 'application/octet-stream';
    // info raw 模式跳过正文抽取，直接对原始响应体切片
    const rawMode =
      params.selector.kind === 'raw' ||
      (params.selector.kind === 'lines' && params.selector.raw) ||
      (params.selector.kind === 'tail' && params.selector.raw);
    // info HTML 响应复用流式提取：一次读取同时得到有界原文与增量正文（raw 模式保持整页字节语义）
    const isHtmlResponse =
      contentType.toLowerCase().includes('text/html') && !rawMode;
    let body: string;
    let bodyTruncated: boolean;
    let streamedText: string | undefined;
    let streamedTitle: string | undefined;
    if (isHtmlResponse) {
      const streamed = await readHtmlStreaming({
        response: res,
        contentType,
        limits: {
          maxChars: Math.max(
            params.maxChars,
            Math.min(params.maxResponseBytes, STREAMING_HTML_MAX_TEXT_CHARS),
          ),
          maxBytes: params.maxResponseBytes,
          maxDurationMs: params.timeoutSeconds * 1000,
        },
        stopWhenRawFull: true,
      });
      body = streamed.rawHtml;
      bodyTruncated = Boolean(streamed.rawTruncated);
      // info 未截断的流式正文可作为基础清洗级复用，避免整页重复解析
      if (streamed.mode === 'stream' && !streamed.truncated) {
        streamedText = streamed.text;
        streamedTitle = streamed.title;
      }
    } else {
      const bodyResult = await readResponseText(res, {
        maxBytes: params.maxResponseBytes,
      });
      body = bodyResult.text;
      bodyTruncated = bodyResult.truncated;
    }
    const responseTruncatedWarning = bodyTruncated
      ? `Response body truncated after ${params.maxResponseBytes} bytes.`
      : undefined;

    // 2xx 状态也可能是挑战页，先识别并按换源或可操作错误处理
    const wall = detectBotWall({
      status: res.status,
      contentType,
      headers: headersToRecord(res.headers),
      body,
    });

    let title: string | undefined;
    let extractor = 'raw';
    let text = body;
    let readerAttempts: ReaderAttempt[] | undefined;
    // worker 已按选择器切片时的命中行数
    let localSelectedLines: number | undefined;
    // 当前正文是否已按选择器切片（避免重复切片）
    let textAlreadySliced = false;
    // 订阅源识别：未命中反爬墙且非 raw 模式时，直接响应为 RSS/Atom 或页面声明 alternate 订阅链接
    const feedCandidate =
      !wall.blocked &&
      !rawMode &&
      (/html|xml|rss|atom/i.test(contentType) || body.slice(0, 256).trimStart().startsWith('<'));
    const feed = feedCandidate
      ? await resolveFeedContent({
          html: body,
          url: finalUrl,
          contentType,
          timeoutSeconds: params.timeoutSeconds,
        })
      : null;
    if (wall.blocked) {
      const rendered = await tryBrowserFetchFallback({
        url: finalUrl,
        timeoutMs: params.timeoutSeconds * 1000,
        extractMode: params.extractMode,
      });
      if (rendered) {
        text = rendered.text;
        title = rendered.title;
        extractor = 'browser';
        readerAttempts = rendered.readerAttempts;
      } else {
        const firecrawl = params.firecrawlEnabled
          ? await tryFirecrawlFallback({ ...params, url: finalUrl })
          : null;
        if (!firecrawl) {
          throw createBotWallError(wall, res.status);
        }
        text = firecrawl.text;
        title = firecrawl.title;
        extractor = 'firecrawl';
      }
    } else if (rawMode) {
      extractor = 'raw';
    } else if (feed) {
      text = params.extractMode === 'text' ? markdownToText(feed.text) : feed.text;
      title = feed.title;
      extractor = feed.kind === 'markdown' ? 'alternate-markdown' : 'feed';
    } else if (contentType.includes('text/markdown')) {
      // Cloudflare Markdown for Agents: server returned pre-rendered markdown
      extractor = 'cf-markdown';
      if (params.extractMode === 'text') {
        text = markdownToText(body);
      }
    } else if (contentType.includes('text/html')) {
      // info 本地正文抽取下沉 worker（大页面），小页面/线程失败同进程提取
      const offMain = await extractHtmlOffMain(
        {
          url: finalUrl,
          html: body,
          extractMode: params.extractMode,
          readabilityEnabled: params.readabilityEnabled,
          siteReadersEnabled: params.siteReadersEnabled,
          maxChars: params.maxChars,
          selector: params.selector,
          ...(streamedText ? { streamText: streamedText } : {}),
          ...(streamedTitle ? { streamTitle: streamedTitle } : {}),
        },
        { timeoutMs: params.timeoutSeconds * 1000 },
      );
      const chain = offMain.result;
      // info 与原链一致：本地仅命中基础清洗/纯文本时，远端提取器优先
      const firecrawlNeeded =
        params.firecrawlEnabled &&
        (!chain.ok || chain.method === 'basic' || chain.method === 'plain');
      const firecrawlCandidate = firecrawlNeeded
        ? await tryFirecrawlFallback({ ...params, url: finalUrl })
        : null;
      const firecrawl =
        firecrawlCandidate && firecrawlCandidate.text.trim()
          ? firecrawlCandidate
          : null;
      if (firecrawl) {
        text = firecrawl.text;
        title = firecrawl.title;
        extractor = 'firecrawl';
        readerAttempts = withFirecrawlAttempt(
          chain.attempts,
          true,
          firecrawl.text.length,
        );
      } else if (chain.ok) {
        text = chain.text;
        title = chain.title;
        extractor =
          chain.method === 'none'
            ? 'raw-html'
            : READER_METHOD_LABELS[chain.method];
        readerAttempts = firecrawlNeeded
          ? withFirecrawlAttempt(chain.attempts, false, 0)
          : chain.attempts;
        // info worker 已按选择器切片并裁剪，主线程不再重复切片
        textAlreadySliced = true;
        localSelectedLines = chain.selectedLines;
      } else {
        const detail = chain.attempts
          .map((item) => `${item.method}:${item.reason}`)
          .join(', ');
        throw new Error(
          `Web fetch extraction failed: ${detail || 'no extractor produced content'}.`,
        );
      }
    } else if (contentType.includes('application/json')) {
      try {
        text = JSON.stringify(JSON.parse(body), null, 2);
        extractor = 'json';
      } catch {
        text = body;
        extractor = 'raw';
      }
    }

    // info 行范围/tail 选择器对抽取后的正文切片；none/raw 原样返回
    const sliced = textAlreadySliced
      ? { text, selectedLines: localSelectedLines ?? 0 }
      : sliceUrlBody(text, params.selector);
    text = sliced.text;

    const wrapped = await attachWebFetchSpill(
      text,
      wrapWebFetchContent(text, params.maxChars),
    );
    const wrappedTitle = title ? wrapWebFetchField(title) : undefined;
    const wrappedWarning = wrapWebFetchField(responseTruncatedWarning);
    const payload = {
      url: params.url, // Keep raw for tool chaining
      finalUrl, // Keep raw
      status: res.status,
      contentType: normalizedContentType, // Protocol metadata, don't wrap
      title: wrappedTitle,
      extractMode: params.extractMode,
      extractor,
      ...(params.selector.kind !== 'none' ? { readSelector: params.selector } : {}),
      ...(params.selector.kind === 'lines' || params.selector.kind === 'tail'
        ? { selectedLines: sliced.selectedLines }
        : {}),
      ...(readerAttempts ? { readerAttempts } : {}),
      externalContent: {
        untrusted: true,
        source: 'web_fetch',
        wrapped: true,
      },
      truncated: wrapped.truncated,
      length: wrapped.wrappedLength,
      rawLength: wrapped.rawLength, // Actual content length, not wrapped
      wrappedLength: wrapped.wrappedLength,
      fetchedAt: new Date().toISOString(),
      tookMs: Date.now() - start,
      text: wrapped.text,
      warning: wrappedWarning,
    };
    writeCache(FETCH_CACHE, cacheKey, payload, params.cacheTtlMs);
    return payload;
  } finally {
    if (release) {
      await release();
    }
  }
}

/** 浏览器 JS 兜底结果 */
interface BrowserFetchFallbackResult {
  /** 抽取后的正文 */
  text: string;
  /** 页面标题 */
  title?: string;
  /** 最终 URL */
  finalUrl: string;
  /** reader 链尝试记录 */
  readerAttempts?: ReaderAttempt[];
}

/**
 * 静态抓取遇墙时用隐藏浏览器重新渲染并抽取正文。
 * @param input 目标地址、超时、抽取模式与取消信号
 * @returns 兜底结果；渲染失败或仍为墙页时返回 null
 */
async function tryBrowserFetchFallback(input: {
  url: string;
  timeoutMs: number;
  extractMode: ExtractMode;
  signal?: AbortSignal;
}): Promise<BrowserFetchFallbackResult | null> {
  try {
    const page = await renderHtmlWithBrowser({
      url: input.url,
      timeoutMs: input.timeoutMs,
      ...(input.signal ? { signal: input.signal } : {}),
    });
    if (!page) {
      return null;
    }
    const wall = detectBotWall({
      status: 200,
      contentType: 'text/html',
      headers: {},
      body: page.html,
    });
    if (wall.blocked) {
      return null;
    }
    const chain = await extractWithReaderChain({
      url: page.url,
      html: page.html,
      extractMode: input.extractMode,
      readabilityEnabled: true,
      firecrawlEnabled: false,
      siteReadersEnabled: true,
      overallTimeoutMs: input.timeoutMs,
    });
    if (!chain.ok) {
      return null;
    }
    return {
      text: chain.text,
      ...(chain.title ? { title: chain.title } : {}),
      finalUrl: page.url,
      readerAttempts: chain.attempts,
    };
  } catch (error) {
    aiToolLogger.debug(
      `[web-fetch] 浏览器兜底失败 ${redactUrlForDebugLog(input.url)}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

async function tryFirecrawlFallback(
  params: FirecrawlRuntimeParams & { url: string; extractMode: ExtractMode },
  signal?: AbortSignal,
): Promise<{ text: string; title?: string } | null> {
  const firecrawlParams = toFirecrawlContentParams(params);
  if (!firecrawlParams) {
    return null;
  }
  try {
    const firecrawl = await fetchFirecrawlContent({
      ...firecrawlParams,
      signal,
    });
    return { text: firecrawl.text, title: firecrawl.title };
  } catch (error) {
    aiToolLogger.debug(
      `[web-fetch] Firecrawl fallback failed for ${redactUrlForDebugLog(params.url)}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}
