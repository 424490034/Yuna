import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { webSearchService } from '../../../../ai/tools/openclaw/web/WebSearchService';
import { catalogToolDesc } from './catalogToolDesc';

/** web__fetch entry 完整描述（目录覆盖优先） */
const WEB_FETCH_DESC =
  'Fetch the readable content from one or more known web page URLs. ' +
  'Redirects are followed automatically. ' +
  'Use this when you already have specific URLs from the user, prior context, or web__search. ' +
  "Don't use this when you only have a topic or question; call web__search first. " +
  'Cite sources by URL in your final answer.';
/** web__search entry 完整描述（目录覆盖优先） */
const WEB_SEARCH_DESC =
  'Search the web for current information, news, and real-time data. ' +
  'Use this when the user asks about recent events, current prices, or live data. ' +
  'You may call this multiple times with different queries to broaden coverage. ' +
  'Cite sources by URL in your final answer.';

// 定义 web__search 工具的输入 Schema
const webSearchInputSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Query must be at least 2 characters')
    .describe(
      'Self-contained web search query. MUST NOT use pronouns ("it", "their") or context-dependent ' +
        'references; expand the topic from earlier messages when the user asks a follow-up.',
    ),
});

// 定义 web__fetch 工具的输入 Schema
// info 双模式：urls 批量抓取（外部摘要服务）+ url 单链接请求构造（本地 fetch，method/headers/body）
const webFetchInputSchema = z.object({
  urls: z
    .array(z.string().trim().url('URL must be valid'))
    .min(1)
    .max(20, 'Fetch at most 20 URLs per call')
    .optional()
    .describe(
      'Absolute web page URLs to fetch and summarize. Use web__search first when you do not know the URL.',
    ),
  url: z
    .string()
    .trim()
    .url('URL must be valid')
    .optional()
    .describe('Single URL to fetch with full request control (alternative to urls)'),
  method: z
    .enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'])
    .optional()
    .describe('HTTP method (default GET; only valid with url)'),
  headers: z
    .record(z.string(), z.string())
    .optional()
    .describe('Custom request headers (only valid with url)'),
  body: z
    .string()
    .optional()
    .describe('Request body string (POST/PUT/PATCH; only valid with url)'),
});

/** 单链接本地抓取超时（毫秒） */
const FETCH_TIMEOUT_MS = 30_000;

/** 单链接本地抓取大小上限（字节） */
const FETCH_MAX_BYTES = 200 * 1024;

/**
 * 本地单链接抓取（完整请求构造能力；只读工具语义）
 * @returns 成功返回 status 头 + 正文（超限截断）；HTTP ≥400 返回 error 文本
 */
async function localFetchUrl(input: {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const method = (input.method ?? 'GET').toUpperCase();
    const hasBody = input.body !== undefined && method !== 'GET' && method !== 'HEAD';
    const res = await fetch(input.url, {
      method,
      headers: {
        'user-agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
        ...(input.headers ?? {}),
      },
      ...(hasBody ? { body: input.body } : {}),
      redirect: 'follow',
      signal: controller.signal,
    });
    // info 流式读取响应体并按 200KB 上限提前中止（避免超大响应全量缓冲占内存）
    let truncated = false;
    const chunks: Buffer[] = [];
    let received = 0;
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        if (value) {
          chunks.push(Buffer.from(value));
          received += value.byteLength;
          if (received >= FETCH_MAX_BYTES) {
            truncated = true;
            // info 达到上限即中止底层连接，不再继续下载剩余字节
            controller.abort();
            break;
          }
        }
      }
    }
    const text = Buffer.concat(chunks)
      .subarray(0, FETCH_MAX_BYTES)
      .toString('utf-8');
    if (res.status >= 400) {
      return `error: HTTP ${res.status} ${res.statusText} fetching ${input.url}\n${text}`;
    }
    return [
      `URL: ${res.url}`,
      `Status: ${res.status} ${res.statusText}`,
      `Content-Type: ${res.headers.get('content-type') ?? 'unknown'}`,
      truncated ? `(body truncated to ${FETCH_MAX_BYTES} bytes)` : '',
      '',
      text,
      truncated ? '\n…（内容超限已截断）' : '',
    ]
      .filter((s) => s !== '')
      .join('\n');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return `error: fetch failed for ${input.url}: ${msg}`;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 搜索结果项类型
 */
interface WebSearchResultItem {
  title: string;
  url: string;
  content: string;
}

/**
 * 搜索结果类型
 */
interface WebSearchFailureItem {
  providerId: string;
  message: string;
}

interface WebSearchSuccessOutput {
  results: WebSearchResultItem[];
  failures?: WebSearchFailureItem[];
}

/**
 * 搜索错误类型
 */
interface WebSearchErrorOutput {
  error: string;
}

/**
 * llms.txt 探测（K6 增量）：对单链接模式的站点根优先探测 LLM 友好索引——
 * .well-known/llms.txt → llms.md；命中（200 且文本非空）直接返回（附来源标注），
 * 未命中静默回落原抓取路径。5s 短超时（探测不应拖慢正常抓取）。
 */
async function tryFetchLlmsIndex(rawUrl: string): Promise<string | null> {
  let origin = '';
  try {
    const parsed = new URL(rawUrl);
    origin = parsed.origin;
  } catch {
    return null;
  }
  if (!origin.startsWith('http')) {
    return null;
  }
  const candidates = [
    `${origin}/.well-known/llms.txt`,
    `${origin}/llms.md`,
  ];
  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate, {
        signal: AbortSignal.timeout(5_000),
        redirect: 'follow',
      });
      if (!res.ok) {
        continue;
      }
      const text = (await res.text()).trim();
      if (text.length > 0) {
        return `[fetched llms index: ${candidate}]\n\n${text}`;
      }
    } catch {
      // info 探测失败静默（网络/超时/非 200），回落原抓取路径
    }
  }
  return null;
}

// info 创建 web__fetch 内置工具的 ToolEntry
// info 命名空间 'web'，defer: 'auto'，适用于所有 Feature
export function createWebFetchToolEntry(): ToolEntry {
  return {
    name: 'web__fetch',
    namespace: 'web',
    description: catalogToolDesc('tool.webFetch', WEB_FETCH_DESC),
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description:
        'Fetch the readable content from one or more known web page URLs. ' +
        'Use web__search first when you do not know the URL.',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: webFetchInputSchema as any,
      execute: async (input: {
        urls?: string[];
        url?: string;
        method?: string;
        headers?: Record<string, string>;
        body?: string;
      }): Promise<string> => {
        // info 单链接模式：先探测站点 LLM 索引（llms.txt/llms.md，文档站命中率高），
        // 未命中再本地 fetch（完整请求构造；30s 超时 + 200KB 截断 + status isError）
        if (input.url) {
          // info 仅 GET 请求参与 llms 探测（带 method/headers/body 的请求按原语义直取）
          if (!input.method && !input.headers && !input.body) {
            const llmsIndex = await tryFetchLlmsIndex(input.url);
            if (llmsIndex) {
              aiLogger.info(`[web__fetch] llms 索引命中: url=${input.url}`);
              return llmsIndex;
            }
          }
          const result = await localFetchUrl({
            url: input.url,
            method: input.method,
            headers: input.headers,
            body: input.body,
          });
          aiLogger.info(
            `[web__fetch] 本地抓取: url=${input.url}, method=${input.method ?? 'GET'}, isError=${result.startsWith('error:')}`,
          );
          return result;
        }
        // info 批量模式：外部摘要服务（既有行为保持兼容）
        try {
          const response = await webSearchService.fetchUrls({
            urls: input.urls ?? [],
          });

          const results: WebSearchResultItem[] = response.results.map(
            (r: { title: string; url: string; content: string }) => ({
              title: r.title,
              url: r.url,
              content: r.content,
            }),
          );

          aiLogger.info(
            `[web__fetch] 抓取成功: urls=${(input.urls ?? []).length}, results=${results.length}`,
          );

          const output: WebSearchSuccessOutput = { results };
          return JSON.stringify(output);
        } catch (error) {
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          aiLogger.error(
            `[web__fetch] 抓取失败: urls=${(input.urls ?? []).join(',')}, error=${errorMsg}`,
          );

          const output: WebSearchErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}

// info 创建 web__search 内置工具的 ToolEntry
// info 命名空间 'web'，defer: 'auto'，适用于所有 Feature
export function createWebSearchToolEntry(): ToolEntry {
  return {
    name: 'web__search',
    namespace: 'web',
    description: catalogToolDesc('tool.webSearch', WEB_SEARCH_DESC),
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description:
        'Search the web for current information. ' +
        'You may call this multiple times with different queries to broaden coverage.',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: webSearchInputSchema as any,
      execute: async (
        input: { query: string },
        // info AI SDK 工具执行第二参：abortSignal 随 httpOptions 透传 provider fetch 链（用户中止回合即中断搜索）
        options?: { abortSignal?: AbortSignal },
      ): Promise<string> => {
        try {
          const response = await webSearchService.searchKeywords(
            {
              keywords: [input.query],
            },
            { signal: options?.abortSignal },
          );

          const results: WebSearchResultItem[] = response.results.map(
            (r: { title: string; url: string; content: string }) => ({
              title: r.title,
              url: r.url,
              content: r.content,
            }),
          );

          aiLogger.info(
            `[web__search] 搜索成功: query=${input.query}, results=${results.length}`,
          );

          // info 空结果返回明确文案（引导模型换关键词重试而非解读空 JSON）
          if (results.length === 0) {
            return `No search results found for "${input.query}". Try different or more specific keywords.`;
          }

          // info 部分成功时附带失败源详情，便于模型区分主源与兜底源
          const failures = response.failures?.map((failure) => ({
            providerId: failure.providerId,
            message: failure.message,
          }));
          const output: WebSearchSuccessOutput = {
            results,
            ...(failures && failures.length > 0 ? { failures } : {}),
          };
          return JSON.stringify(output);
        } catch (error) {
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          aiLogger.error(
            `[web__search] 搜索失败: query=${input.query}, error=${errorMsg}`,
          );

          const output: WebSearchErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}