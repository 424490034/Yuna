/**
 * MCP OAuth 403 insufficient_scope step-up 纯核心。
 *
 * 口径：
 * - challenge 可来自工具结果 `_meta["mcp/www_authenticate"]` 或 transport 错误消息尾；
 * - 只有 RFC 6750 §3.1 的 insufficient_scope 触发 step-up，其余 403 归链路 token refresh；
 * - 授权 scope 取 granted ∪ advertised ∪ challenged 并集（去重保序）。
 */

import {
  parseAuthChallengeList,
  parseProtectedResourceMetadata,
  resolveProtectedResourceMetadataUrl,
} from '../mcpOAuthResourceMetadataCore';

/** step-up 触发时携带的 challenge 信息 */
export interface McpStepUpChallenge {
  /** 原始 WWW-Authenticate 头文本列表 */
  headers: string[];
  /** challenge 声明的 scope（可缺省） */
  scope?: string;
  /** challenge 声明的元数据地址（可缺省） */
  resourceMetadataUrl?: string;
}

/** 从消息中提取 WWW-Authenticate 文本（支持 `[WWW-Authenticate: ...]` 尾注与裸 Bearer） */
function extractChallengeHeaders(message: string): string[] {
  const headers: string[] = [];
  const bracketPattern = /\[\s*WWW-Authenticate:\s*([^\]]+?)\s*\]/gi;
  let match = bracketPattern.exec(message);
  while (match) {
    if (match[1].trim()) headers.push(match[1].trim());
    match = bracketPattern.exec(message);
  }
  if (headers.length === 0 && /\bbearer\b/i.test(message)) {
    const bearerIndex = message.search(/\bbearer\b/i);
    headers.push(message.slice(bearerIndex).trim());
  }
  return headers;
}

/** 由原始头列表构造 step-up challenge（仅 insufficient_scope 返回） */
function buildStepUpChallenge(headers: string[]): McpStepUpChallenge | undefined {
  if (headers.length === 0) return undefined;
  const parsed = parseAuthChallengeList(headers);
  const insufficient =
    parsed.error?.toLowerCase() === 'insufficient_scope' ||
    headers.some((header) => /insufficient_scope/i.test(header));
  if (!insufficient) return undefined;
  return {
    headers,
    ...(parsed.scope ? { scope: parsed.scope } : {}),
    ...(parsed.resourceMetadataUrl ? { resourceMetadataUrl: parsed.resourceMetadataUrl } : {}),
  };
}

/** 从工具结果 `_meta["mcp/www_authenticate"]` 提取 step-up challenge */
export function extractStepUpChallengeFromResult(result: unknown): McpStepUpChallenge | undefined {
  const shaped = result as { isError?: boolean; _meta?: Record<string, unknown> } | null;
  if (!shaped?.isError || !shaped._meta) return undefined;
  const values = shaped._meta['mcp/www_authenticate'];
  if (!Array.isArray(values)) return undefined;
  const headers = values.filter(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );
  return buildStepUpChallenge(headers);
}

/** 从 transport 错误消息提取 step-up challenge */
export function extractStepUpChallengeFromError(error: unknown): McpStepUpChallenge | undefined {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  if (!message) return undefined;
  const headers = extractChallengeHeaders(message);
  const fromHeaders = buildStepUpChallenge(headers);
  if (fromHeaders) return fromHeaders;
  // info 无 WWW-Authenticate 头但消息显式声明 insufficient_scope 时同样触发
  if (/insufficient_scope/i.test(message)) {
    return { headers: headers.length > 0 ? headers : [message] };
  }
  return undefined;
}

/** scope 并集（granted → advertised → challenged，去重保序） */
export function mergeStepUpScopes(input: {
  granted?: string;
  advertised?: readonly string[];
  challenged?: string;
}): string {
  const result: string[] = [];
  const push = (scope: string | undefined): void => {
    for (const item of (scope ?? '').split(/\s+/)) {
      const trimmed = item.trim();
      if (trimmed && !result.includes(trimmed)) result.push(trimmed);
    }
  };
  push(input.granted);
  for (const scope of input.advertised ?? []) push(scope);
  push(input.challenged);
  return result.join(' ');
}

/** 读取保护资源元数据声明的 advertised scope（失败返回空数组） */
export async function fetchAdvertisedScopes(input: {
  serverUrl: string;
  resourceMetadataUrl?: string;
  fetchImpl?: typeof fetch;
}): Promise<string[]> {
  const url = resolveProtectedResourceMetadataUrl({
    serverUrl: input.serverUrl,
    ...(input.resourceMetadataUrl ? { challengeUrl: input.resourceMetadataUrl } : {}),
  });
  if (!url) return [];
  try {
    const response = await (input.fetchImpl ?? fetch)(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return [];
    const metadata = parseProtectedResourceMetadata(await response.json());
    return metadata.scopesSupported;
  } catch {
    return [];
  }
}
