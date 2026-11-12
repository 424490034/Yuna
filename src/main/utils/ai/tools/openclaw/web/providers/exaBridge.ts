/**
 * exaBridge — Exa REST / MCP 工具桥（IO 层）
 *
 * 口径：
 * - apiKey 与 baseUrl 全部由调用方（Provider 配置）注入，模块内无硬编码密钥；
 * - MCP 走官方远程端点，先 initialize 取会话头，再 tools/call；
 * - 网络失败抛出原始错误，由上层决定降级。
 */

import {
  buildExaContentsBody,
  buildExaSearchBody,
  buildMcpInitializeRequest,
  buildMcpToolCallRequest,
  buildWebsetCreateBody,
  extractMcpToolText,
  parseExaContentsResponse,
  parseExaSearchResponse,
  parseMcpContentText,
  parseMcpResponseText,
  parseMcpSearchText,
  parseWebsetItemsResponse,
  type ExaBridgeResult,
} from './exaBridgeCore';

/** 可注入的 fetch 形态（测试替身用） */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** 默认 Exa API 根 */
export const DEFAULT_EXA_API_BASE = 'https://api.exa.ai';

/** 默认 Exa MCP 端点 */
export const DEFAULT_EXA_MCP_URL = 'https://mcp.exa.ai/mcp';

/** 归一化 API 根（去尾斜杠） */
export function normalizeExaBase(baseUrl?: string): string {
  return (baseUrl || DEFAULT_EXA_API_BASE).replace(/\/+$/, '');
}

/** 解析 JSON 响应（非 2xx 抛出带状态错误） */
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Exa HTTP ${response.status}: ${text.slice(0, 200)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error('Exa 返回非 JSON 响应');
  }
}

/** REST 搜索 */
export async function exaSearchRest(params: {
  apiKey: string;
  baseUrl?: string;
  query: string;
  count: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  startPublishedDate?: string;
  endPublishedDate?: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}): Promise<ExaBridgeResult[]> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const response = await fetchImpl(`${normalizeExaBase(params.baseUrl)}/search`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': params.apiKey },
    body: JSON.stringify(
      buildExaSearchBody({
        query: params.query,
        count: params.count,
        includeDomains: params.includeDomains,
        excludeDomains: params.excludeDomains,
        startPublishedDate: params.startPublishedDate,
        endPublishedDate: params.endPublishedDate,
      }),
    ),
    signal: params.signal,
  });
  return parseExaSearchResponse(await readJson(response), params.query);
}

/** REST 内容抓取 */
export async function exaContentsRest(params: {
  apiKey: string;
  baseUrl?: string;
  urls: string[];
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}): Promise<ExaBridgeResult[]> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const response = await fetchImpl(`${normalizeExaBase(params.baseUrl)}/contents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': params.apiKey },
    body: JSON.stringify(buildExaContentsBody({ urls: params.urls })),
    signal: params.signal,
  });
  return parseExaContentsResponse(await readJson(response));
}

/** 创建 WebSet（返回 webset id） */
export async function exaCreateWebset(params: {
  apiKey: string;
  baseUrl?: string;
  query: string;
  count: number;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}): Promise<string> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const response = await fetchImpl(`${normalizeExaBase(params.baseUrl)}/websets/v0/websets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': params.apiKey },
    body: JSON.stringify(buildWebsetCreateBody({ query: params.query, count: params.count })),
    signal: params.signal,
  });
  const data = await readJson(response);
  const id = data && typeof data === 'object' ? (data as { id?: unknown }).id : undefined;
  if (typeof id !== 'string' || !id) {
    throw new Error('Exa WebSet 创建响应缺少 id');
  }
  return id;
}

/** 查询 WebSet 条目 */
export async function exaWebsetItems(params: {
  apiKey: string;
  baseUrl?: string;
  websetId: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}): Promise<ExaBridgeResult[]> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const response = await fetchImpl(
    `${normalizeExaBase(params.baseUrl)}/websets/v0/websets/${encodeURIComponent(params.websetId)}/items`,
    {
      method: 'GET',
      headers: { 'x-api-key': params.apiKey },
      signal: params.signal,
    },
  );
  return parseWebsetItemsResponse(await readJson(response));
}

/** 建立 MCP 会话（返回 fetch 可复用的会话头） */
async function openMcpSession(params: {
  apiKey: string;
  mcpUrl?: string;
  signal?: AbortSignal;
  fetchImpl: FetchLike;
}): Promise<{ sessionId: string | null }> {
  const endpoint = params.mcpUrl || DEFAULT_EXA_MCP_URL;
  const url = `${endpoint}${endpoint.includes('?') ? '&' : '?'}exaApiKey=${encodeURIComponent(params.apiKey)}`;
  const response = await params.fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify(buildMcpInitializeRequest()),
    signal: params.signal,
  });
  if (!response.ok) {
    throw new Error(`Exa MCP HTTP ${response.status}`);
  }
  await response.text();
  return { sessionId: response.headers.get('mcp-session-id') };
}

/** MCP 工具调用（自动完成 initialize） */
export async function exaMcpCallTool(params: {
  apiKey: string;
  mcpUrl?: string;
  tool: string;
  args: Record<string, unknown>;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}): Promise<string> {
  const fetchImpl = params.fetchImpl ?? fetch;
  const session = await openMcpSession({
    apiKey: params.apiKey,
    mcpUrl: params.mcpUrl,
    signal: params.signal,
    fetchImpl,
  });
  const endpoint = params.mcpUrl || DEFAULT_EXA_MCP_URL;
  const url = `${endpoint}${endpoint.includes('?') ? '&' : '?'}exaApiKey=${encodeURIComponent(params.apiKey)}`;
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(session.sessionId ? { 'mcp-session-id': session.sessionId } : {}),
    },
    body: JSON.stringify(buildMcpToolCallRequest({ id: 2, tool: params.tool, args: params.args })),
    signal: params.signal,
  });
  if (!response.ok) {
    throw new Error(`Exa MCP HTTP ${response.status}`);
  }
  const payload = parseMcpResponseText(await response.text());
  return extractMcpToolText(payload);
}

/** MCP 搜索 */
export async function exaMcpSearch(params: {
  apiKey: string;
  mcpUrl?: string;
  query: string;
  count: number;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}): Promise<ExaBridgeResult[]> {
  const text = await exaMcpCallTool({
    apiKey: params.apiKey,
    mcpUrl: params.mcpUrl,
    tool: 'web_search_exa',
    args: { query: params.query, numResults: params.count },
    signal: params.signal,
    fetchImpl: params.fetchImpl,
  });
  return parseMcpSearchText(text, params.query);
}

/** MCP 内容抓取（单链接） */
export async function exaMcpContents(params: {
  apiKey: string;
  mcpUrl?: string;
  url: string;
  signal?: AbortSignal;
  fetchImpl?: FetchLike;
}): Promise<ExaBridgeResult[]> {
  const text = await exaMcpCallTool({
    apiKey: params.apiKey,
    mcpUrl: params.mcpUrl,
    tool: 'crawling_exa',
    args: { url: params.url },
    signal: params.signal,
    fetchImpl: params.fetchImpl,
  });
  return parseMcpContentText(text, params.url);
}
