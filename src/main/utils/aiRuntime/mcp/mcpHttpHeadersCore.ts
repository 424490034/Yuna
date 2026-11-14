// info MCP HTTP 请求头合并策略
// info 来源优先级：请求级 > 认证级 > 静态级，头名大小写不敏感
// info 凭据头互斥：同一请求只保留一个凭据头，避免同时发送多种凭据

// info 凭据头名称，按固定优先级排列
const CREDENTIAL_HEADER_ORDER = [
  'authorization',
  'proxy-authorization',
  'x-api-key',
  'api-key',
  'x-auth-token',
] as const;

// info 凭据头查询集合
const CREDENTIAL_HEADER_NAMES = new Set<string>(CREDENTIAL_HEADER_ORDER);

// info 来源优先级数值（越大越优先）
const SOURCE_RANK = {
  static: 0,
  auth: 1,
  request: 2,
} as const;

// info 单条头归一化记录
interface NormalizedHeader {
  // info 原始头名
  name: string;
  // info 头值
  value: string;
  // info 小写头名，用于大小写不敏感比较
  lowered: string;
  // info 来源优先级
  rank: number;
  // info 同来源内的出现顺序
  order: number;
}

// info 请求头来源桶
export interface McpHeaderSources {
  // info 服务器配置中的普通静态头
  staticHeaders?: Record<string, string>;
  // info 服务器配置中的凭据头
  authHeaders?: Record<string, string>;
  // info 请求级头（由 transport 或认证流程生成）
  requestHeaders?: Record<string, string>;
}

// info 合并结果
export interface McpMergedHeaderResult {
  // info 最终发送的头
  headers: Record<string, string>;
  // info 因凭据互斥被丢弃的头名（不含值）
  droppedCredentialHeaders: string[];
}

// info 判断头名是否属于凭据族
export function isCredentialHeaderName(name: string): boolean {
  return CREDENTIAL_HEADER_NAMES.has(name.toLowerCase());
}

// info 将来源桶展开为归一化记录
function normalizeSource(
  source: Record<string, string> | undefined,
  rank: number,
): NormalizedHeader[] {
  const entries: NormalizedHeader[] = [];
  if (!source) return entries;
  let order = 0;
  for (const [name, value] of Object.entries(source)) {
    entries.push({ name, value, lowered: name.toLowerCase(), rank, order });
    order += 1;
  }
  return entries;
}

// info 按优先级合并同名非凭据头，高优先级覆盖低优先级
function mergePlainHeaders(entries: NormalizedHeader[]): Map<string, NormalizedHeader> {
  const merged = new Map<string, NormalizedHeader>();
  for (const entry of entries) {
    if (isCredentialHeaderName(entry.name)) continue;
    merged.set(entry.lowered, entry);
  }
  return merged;
}

// info 取凭据头在固定顺序中的位置，未登记返回最大值
function credentialOrder(lowered: string): number {
  const index = CREDENTIAL_HEADER_ORDER.indexOf(lowered as (typeof CREDENTIAL_HEADER_ORDER)[number]);
  return index < 0 ? Number.MAX_SAFE_INTEGER : index;
}

// info 比较两个凭据头的优先级：来源高者优先，同来源按固定顺序
function compareCredential(a: NormalizedHeader, b: NormalizedHeader): number {
  if (a.rank !== b.rank) return b.rank - a.rank;
  const orderDiff = credentialOrder(a.lowered) - credentialOrder(b.lowered);
  if (orderDiff !== 0) return orderDiff;
  return a.order - b.order;
}

// info 合并请求头，执行优先级与凭据互斥
export function mergeMcpHeaders(sources: McpHeaderSources): McpMergedHeaderResult {
  const entries = [
    ...normalizeSource(sources.staticHeaders, SOURCE_RANK.static),
    ...normalizeSource(sources.authHeaders, SOURCE_RANK.auth),
    ...normalizeSource(sources.requestHeaders, SOURCE_RANK.request),
  ];

  const merged = mergePlainHeaders(entries);

  // info 同名凭据头先按来源择优，再在多个凭据头名之间选出唯一胜者
  const credentialByName = new Map<string, NormalizedHeader>();
  for (const entry of entries) {
    if (!isCredentialHeaderName(entry.name)) continue;
    const current = credentialByName.get(entry.lowered);
    if (!current || entry.rank >= current.rank) {
      credentialByName.set(entry.lowered, entry);
    }
  }
  const credentials = [...credentialByName.values()].sort(compareCredential);
  const winner = credentials[0];
  const droppedCredentialHeaders = credentials
    .slice(1)
    .map((entry) => entry.name);

  const headers: Record<string, string> = {};
  for (const entry of [...merged.values(), ...(winner ? [winner] : [])]) {
    headers[entry.name] = entry.value;
  }

  // info 按小写头名排序，保证相同输入产生稳定顺序
  const sortedHeaders: Record<string, string> = {};
  for (const name of Object.keys(headers).sort((a, b) =>
    a.toLowerCase().localeCompare(b.toLowerCase()),
  )) {
    sortedHeaders[name] = headers[name];
  }

  return { headers: sortedHeaders, droppedCredentialHeaders };
}

// info 拆分服务器配置头：凭据类进入认证桶，其余进入静态桶
export function splitConfiguredHeaders(headers?: Record<string, string>): {
  staticHeaders: Record<string, string>;
  authHeaders: Record<string, string>;
} {
  const staticHeaders: Record<string, string> = {};
  const authHeaders: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (isCredentialHeaderName(name)) authHeaders[name] = value;
    else staticHeaders[name] = value;
  }
  return { staticHeaders, authHeaders };
}

// info 仅返回头名用于日志，避免任何密钥值落盘
export function describeMcpHeaderNames(headers: Record<string, string>): string[] {
  return Object.keys(headers).sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}
