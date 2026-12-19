/**
 * MCP OAuth 保护资源元数据核心（RFC 9728 / RFC 6750）。
 *
 * 口径：
 * - 从 WWW-Authenticate challenge 提取 resource_metadata、scope 与 error；
 * - 依据服务器 URL 推导路径插入的 protected-resource 元数据地址；
 * - challenge 给出的地址仅在与服务器同域时采纳，防跨源探测；
 * - 解析元数据中的 resource / scopes_supported / authorization_servers；
 * - 资源地址校验与 scope 选择保持确定性，供刷新与授权两条路径共用。
 */

/** 从 challenge 提取的授权参数 */
export interface McpAuthChallengeParams {
  /** 保护资源元数据地址（RFC 9728） */
  resourceMetadataUrl?: string;
  /** 资源所需 scope（RFC 6750） */
  scope?: string;
  /** challenge 错误码（如 insufficient_scope） */
  error?: string;
}

/** 保护资源元数据关键字段 */
export interface McpProtectedResourceMetadata {
  /** 资源标识（token 的 audience） */
  resource?: string;
  /** 资源支持的 scope */
  scopesSupported: string[];
  /** 授权服务器列表 */
  authorizationServers: string[];
}

/** 仅允许 http/https 远程地址 */
function parseHttpUrl(raw: string | undefined): URL | undefined {
  if (!raw) {
    return undefined;
  }
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : undefined;
  } catch {
    return undefined;
  }
}

/** 提取 challenge 中的单个字段（支持引号与裸值） */
function readChallengeField(header: string, field: string): string | undefined {
  const pattern = new RegExp(`(?:^|[\\s,])${field}\\s*=\\s*(?:"([^"]*)"|([^\\s,]+))`, 'i');
  const match = pattern.exec(header);
  const value = (match?.[1] ?? match?.[2] ?? '').trim();
  return value || undefined;
}

/**
 * 解析单条 WWW-Authenticate challenge。
 * @param header challenge 文本
 * @returns 提取到的授权参数（缺失字段省略）
 */
export function parseWwwAuthenticateChallenge(
  header: string | null | undefined,
): McpAuthChallengeParams {
  if (!header || !header.trim()) {
    return {};
  }
  const resourceMetadataUrl = readChallengeField(header, 'resource_metadata');
  const scope = readChallengeField(header, 'scope');
  const error = readChallengeField(header, 'error');
  const result: McpAuthChallengeParams = {};
  if (resourceMetadataUrl) {
    result.resourceMetadataUrl = resourceMetadataUrl;
  }
  if (scope) {
    result.scope = scope;
  }
  if (error) {
    result.error = error;
  }
  return result;
}

/**
 * 合并多条 challenge：按顺序取首个非空字段。
 * @param headers challenge 文本列表
 * @returns 合并后的授权参数
 */
export function parseAuthChallengeList(
  headers: readonly string[] | undefined,
): McpAuthChallengeParams {
  const merged: McpAuthChallengeParams = {};
  for (const header of headers ?? []) {
    const parsed = parseWwwAuthenticateChallenge(header);
    if (!merged.resourceMetadataUrl && parsed.resourceMetadataUrl) {
      merged.resourceMetadataUrl = parsed.resourceMetadataUrl;
    }
    if (!merged.scope && parsed.scope) {
      merged.scope = parsed.scope;
    }
    if (!merged.error && parsed.error) {
      merged.error = parsed.error;
    }
  }
  return merged;
}

/**
 * 推导 RFC 9728 路径插入的保护资源元数据地址。
 * @param serverUrl MCP 服务器地址
 * @returns 元数据地址；非 http(s) 返回 undefined
 */
export function buildProtectedResourceMetadataUrl(
  serverUrl: string | undefined,
): string | undefined {
  const url = parseHttpUrl(serverUrl);
  if (!url) {
    return undefined;
  }
  const path = url.pathname.replace(/\/+$/, '');
  const metadata = new URL(`/.well-known/oauth-protected-resource${path}`, url.origin);
  return metadata.toString();
}

/**
 * 解析生效的保护资源元数据地址：challenge 地址同域优先，否则按路径推导。
 * @param input 服务器地址与 challenge 声明地址
 * @returns 生效地址；服务器地址非法返回 undefined
 */
export function resolveProtectedResourceMetadataUrl(input: {
  /** MCP 服务器地址 */
  serverUrl?: string;
  /** challenge 声明的地址 */
  challengeUrl?: string;
}): string | undefined {
  const server = parseHttpUrl(input.serverUrl);
  if (!server) {
    return undefined;
  }
  const challenge = parseHttpUrl(input.challengeUrl);
  if (challenge && challenge.origin === server.origin) {
    return challenge.toString();
  }
  return buildProtectedResourceMetadataUrl(input.serverUrl);
}

/**
 * 解析保护资源元数据文档字段。
 * @param doc 远端 JSON 文档
 * @returns 归一后的关键字段（非法字段省略）
 */
export function parseProtectedResourceMetadata(
  doc: unknown,
): McpProtectedResourceMetadata {
  const record = doc && typeof doc === 'object' && !Array.isArray(doc)
    ? (doc as Record<string, unknown>)
    : {};
  const resource = typeof record.resource === 'string' && record.resource.trim()
    ? record.resource.trim()
    : undefined;
  const scopesSupported = Array.isArray(record.scopes_supported)
    ? record.scopes_supported.filter(
        (value): value is string => typeof value === 'string' && value.trim() !== '',
      )
    : [];
  const authorizationServers = Array.isArray(record.authorization_servers)
    ? record.authorization_servers.filter(
        (value): value is string => typeof value === 'string' && value.trim() !== '',
      )
    : [];
  return {
    ...(resource ? { resource } : {}),
    scopesSupported,
    authorizationServers,
  };
}

/**
 * 判断请求资源与元数据声明资源是否兼容（同域且路径前缀匹配）。
 * @param requested 本次请求的资源地址
 * @param configured 元数据声明的资源地址
 * @returns 兼容返回 true
 */
export function isProtectedResourceAllowed(
  requested: string | undefined,
  configured: string | undefined,
): boolean {
  const left = parseHttpUrl(requested);
  const right = parseHttpUrl(configured);
  if (!left || !right || left.origin !== right.origin) {
    return false;
  }
  if (left.pathname.length < right.pathname.length) {
    return false;
  }
  const leftPath = left.pathname.endsWith('/') ? left.pathname : `${left.pathname}/`;
  const rightPath = right.pathname.endsWith('/') ? right.pathname : `${right.pathname}/`;
  return leftPath.startsWith(rightPath);
}

/**
 * 选择授权请求携带的资源标识：元数据声明优先，回退服务器地址。
 * @param input 服务器地址与元数据
 * @returns 资源标识；服务器地址非法返回 undefined
 */
export function selectAuthResource(input: {
  /** MCP 服务器地址 */
  serverUrl?: string;
  /** 保护资源元数据 */
  metadata?: McpProtectedResourceMetadata;
}): { resource: string; source: 'metadata' | 'server' } | undefined {
  const server = parseHttpUrl(input.serverUrl);
  if (!server) {
    return undefined;
  }
  server.hash = '';
  const declared = input.metadata?.resource;
  if (declared && isProtectedResourceAllowed(server.toString(), declared)) {
    return { resource: declared, source: 'metadata' };
  }
  return { resource: server.toString(), source: 'server' };
}

/**
 * 选择授权 scope：challenge > 元数据 scopes_supported > 客户端缺省。
 * @param input 三来源 scope
 * @returns 空格分隔的 scope；全空返回 undefined
 */
export function selectAuthScope(input: {
  /** challenge 声明的 scope */
  challengeScope?: string;
  /** 元数据声明的 scope 列表 */
  metadataScopes?: readonly string[];
  /** 客户端缺省 scope */
  clientScope?: string;
}): string | undefined {
  const challenge = input.challengeScope?.trim();
  if (challenge) {
    return challenge;
  }
  const metadata = (input.metadataScopes ?? [])
    .map((value) => value.trim())
    .filter((value) => value !== '');
  if (metadata.length > 0) {
    return metadata.join(' ');
  }
  const client = input.clientScope?.trim();
  return client || undefined;
}
