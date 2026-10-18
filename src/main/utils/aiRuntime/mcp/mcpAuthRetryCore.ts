/**
 * mcpAuthRetryCore — MCP 工具调用 401 会话中刷新纯核心
 *
 * 会话中 token 过期（首连后 401）时：
 * 1. 检测 SDK callTool 错误是否为 401/Unauthorized（含 transport 层 McpError -32000）；
 * 2. 若 provider 缓存了 refresh_token，SDK transport 层在下一次连接时会自动刷新；
 *    此处仅决策「重试一次」，配合触发重连完成刷新；
 * 3. WWW-Authenticate challenge（result._meta['mcp/www_authenticate']）同走一次重试。
 * 语义约束：一次重试上限，不无限循环（防 401 死循环拖垮会话）。
 */

/** 401 判定：SDK 错误消息/名称含 Unauthorized 或 401（含 McpError -32000 包装） */
export function isMcpUnauthorizedError(error: unknown): boolean {
  if (!error) return false;
  const name = error instanceof Error ? error.name : '';
  const message = error instanceof Error ? error.message : String(error);
  return (
    name === 'UnauthorizedError' ||
    message.includes('Unauthorized') ||
    message.includes('401') ||
    message.includes('-32000')
  );
}

/** WWW-Authenticate challenge 形状（result._meta 提取） */
export interface McpWwwAuthenticateChallenge {
  wwwAuthenticate: string[];
}

/** 从成功/isError 工具结果 _meta 提取 WWW-Authenticate challenge（模型侧 401 challenge） */
export function getMcpAuthChallenge(result: unknown): McpWwwAuthenticateChallenge | undefined {
  const shaped = result as { isError?: boolean; _meta?: Record<string, unknown> } | null;
  if (!shaped?.isError || !shaped._meta) return undefined;
  const values = shaped._meta['mcp/www_authenticate'];
  if (!Array.isArray(values)) return undefined;
  const wwwAuthenticate = values.filter(
    (value): value is string => typeof value === 'string' && value.trim() !== '',
  );
  return wwwAuthenticate.length > 0 ? { wwwAuthenticate } : undefined;
}

/** 会话中 401 重试决策：单次触发（retryCount=0 才重试；防死循环） */
export function shouldRetryAfterAuthError(retryCount: number): boolean {
  return retryCount === 0;
}
