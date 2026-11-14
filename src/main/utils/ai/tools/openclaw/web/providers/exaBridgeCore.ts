/**
 * exaBridgeCore — Exa 搜索/内容/websets 桥纯逻辑
 *
 * 口径：
 * - 复用 Exa Provider 配置与鉴权（apiKey 由调用方注入，禁止写死）；
 * - 同时支持官方 MCP JSON-RPC 与 REST 内容接口，解析结果统一为搜索结果形状；
 * - WebSets 走 REST 创建与条目查询，不做本地轮询。
 */

/** 统一跨源结果形状 */
export interface ExaBridgeResult {
  /** 标题 */
  title: string;
  /** 链接 */
  url: string;
  /** 正文/摘要 */
  content: string;
  /** 来源输入 */
  sourceInput: string;
}

/** MCP JSON-RPC 请求体 */
export interface ExaMcpRequest {
  /** JSON-RPC 版本 */
  jsonrpc: '2.0';
  /** 请求 id */
  id: number;
  /** 方法名 */
  method: string;
  /** 参数 */
  params?: Record<string, unknown>;
}

/** 安全取字符串（空白折叠） */
function asText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

/** 安全取 http/https 链接 */
function asUrl(value: unknown): string {
  if (typeof value !== 'string') {
    return '';
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : '';
  } catch {
    return '';
  }
}

/** 构造 Exa 搜索请求体 */
export function buildExaSearchBody(params: {
  query: string;
  count: number;
  includeDomains?: string[];
  excludeDomains?: string[];
  startPublishedDate?: string;
  endPublishedDate?: string;
}): Record<string, unknown> {
  return {
    query: params.query,
    numResults: params.count,
    type: 'auto',
    contents: { text: true },
    ...(params.includeDomains && params.includeDomains.length > 0
      ? { includeDomains: params.includeDomains }
      : {}),
    ...(params.excludeDomains && params.excludeDomains.length > 0
      ? { excludeDomains: params.excludeDomains }
      : {}),
    ...(params.startPublishedDate ? { startPublishedDate: params.startPublishedDate } : {}),
    ...(params.endPublishedDate ? { endPublishedDate: params.endPublishedDate } : {}),
  };
}

/** 解析 Exa 搜索响应 */
export function parseExaSearchResponse(data: unknown, sourceInput: string): ExaBridgeResult[] {
  if (!data || typeof data !== 'object') {
    return [];
  }
  const list = (data as { results?: unknown }).results;
  if (!Array.isArray(list)) {
    return [];
  }
  const out: ExaBridgeResult[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const row = item as Record<string, unknown>;
    const url = asUrl(row.url);
    if (!url) {
      continue;
    }
    out.push({
      title: asText(row.title) || url,
      url,
      content: asText(row.text) || asText(row.summary) || '',
      sourceInput,
    });
  }
  return out;
}

/** 构造 Exa 内容抓取请求体 */
export function buildExaContentsBody(params: {
  urls: string[];
  text?: boolean;
}): Record<string, unknown> {
  return {
    urls: params.urls,
    text: params.text !== false,
  };
}

/** 解析 Exa 内容响应 */
export function parseExaContentsResponse(data: unknown): ExaBridgeResult[] {
  if (!data || typeof data !== 'object') {
    return [];
  }
  const list = (data as { results?: unknown }).results;
  if (!Array.isArray(list)) {
    return [];
  }
  const out: ExaBridgeResult[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const row = item as Record<string, unknown>;
    const url = asUrl(row.url);
    if (!url) {
      continue;
    }
    out.push({
      title: asText(row.title) || url,
      url,
      content: asText(row.text) || '',
      sourceInput: url,
    });
  }
  return out;
}

/** 构造 MCP 初始化请求 */
export function buildMcpInitializeRequest(id = 1): ExaMcpRequest {
  return {
    jsonrpc: '2.0',
    id,
    method: 'initialize',
    params: {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'yuna-websearch', version: '1.0.0' },
    },
  };
}

/** 构造 MCP 工具调用请求 */
export function buildMcpToolCallRequest(params: {
  id: number;
  tool: string;
  args: Record<string, unknown>;
}): ExaMcpRequest {
  return {
    jsonrpc: '2.0',
    id: params.id,
    method: 'tools/call',
    params: { name: params.tool, arguments: params.args },
  };
}

/** 解析 MCP 响应文本（兼容 SSE data 行与纯 JSON） */
export function parseMcpResponseText(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith('{')) {
    try {
      return JSON.parse(trimmed) as unknown;
    } catch {
      return null;
    }
  }
  const lines = trimmed.split(/\r?\n/);
  for (const line of lines) {
    if (!line.startsWith('data:')) {
      continue;
    }
    const payload = line.slice(5).trim();
    try {
      return JSON.parse(payload) as unknown;
    } catch {
      continue;
    }
  }
  return null;
}

/** 从 MCP 响应中提取工具输出文本 */
export function extractMcpToolText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') {
    return '';
  }
  const result = (payload as { result?: unknown }).result;
  if (!result || typeof result !== 'object') {
    return '';
  }
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) {
    return '';
  }
  return content
    .map((part) => {
      if (!part || typeof part !== 'object') {
        return '';
      }
      const text = (part as Record<string, unknown>).text;
      return typeof text === 'string' ? text : '';
    })
    .filter(Boolean)
    .join('\n');
}

/** 从 MCP 工具文本解析搜索结果（Exa 返回 JSON 文本） */
export function parseMcpSearchText(text: string, sourceInput: string): ExaBridgeResult[] {
  const parsed = parseMcpResponseText(text);
  if (parsed) {
    const direct = parseExaSearchResponse(parsed, sourceInput);
    if (direct.length > 0) {
      return direct;
    }
    const nested = (parsed as { results?: unknown }).results;
    if (Array.isArray(nested)) {
      return parseExaSearchResponse({ results: nested }, sourceInput);
    }
  }
  return [];
}

/** 从 MCP 内容文本解析抓取结果（单条正文） */
export function parseMcpContentText(text: string, url: string): ExaBridgeResult[] {
  const body = text.trim();
  if (!body) {
    return [];
  }
  return [{ title: url, url, content: body, sourceInput: url }];
}

/** WebSets 创建请求体 */
export function buildWebsetCreateBody(params: {
  query: string;
  count: number;
}): Record<string, unknown> {
  return {
    search: { query: params.query, count: params.count },
    enrichments: [],
  };
}

/** 解析 WebSets 条目响应 */
export function parseWebsetItemsResponse(data: unknown): ExaBridgeResult[] {
  if (!data || typeof data !== 'object') {
    return [];
  }
  const list = (data as { data?: unknown }).data;
  if (!Array.isArray(list)) {
    return [];
  }
  const out: ExaBridgeResult[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const row = item as Record<string, unknown>;
    const properties = row.properties && typeof row.properties === 'object'
      ? (row.properties as Record<string, unknown>)
      : {};
    const url = asUrl(properties.url) || asUrl(row.url);
    if (!url) {
      continue;
    }
    const description = asText(properties.description) || asText(row.description);
    out.push({
      title: asText(properties.name) || asText(row.name) || url,
      url,
      content: description,
      sourceInput: asText(row.id) || url,
    });
  }
  return out;
}
