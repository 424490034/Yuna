// info MCP HTTP 请求头合并策略
// info 来源优先级：请求级 > 认证级 > 静态级，头名大小写不敏感
// info 凭据头互斥按域隔离：同一目标域只保留一个凭据头，代理域凭据独立保留

// info 凭据头名称，按目标域优先级排列
const CREDENTIAL_HEADER_ORDER = [
  'authorization',
  'x-api-key',
  'api-key',
  'x-auth-token',
  'proxy-authorization',
] as const;

// info 凭据头查询集合
const CREDENTIAL_HEADER_NAMES = new Set<string>(CREDENTIAL_HEADER_ORDER);

// info 凭据域：目标域凭据竞争同一请求，代理域凭据互不淘汰
type CredentialDomain = 'target' | 'proxy';

// info 凭据头所属域
const CREDENTIAL_DOMAINS: Record<string, CredentialDomain> = {
  authorization: 'target',
  'x-api-key': 'target',
  'api-key': 'target',
  'x-auth-token': 'target',
  'proxy-authorization': 'proxy',
};

// info 凭据域处理顺序，保证丢弃列表稳定
const CREDENTIAL_DOMAIN_ORDER: CredentialDomain[] = ['target', 'proxy'];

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

// info 取凭据头所属域，未登记按目标域处理
function credentialDomain(lowered: string): CredentialDomain {
  return CREDENTIAL_DOMAINS[lowered] ?? 'target';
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

  // info 同名凭据头先按来源择优，作为各域互斥的候选
  const credentialByName = new Map<string, NormalizedHeader>();
  for (const entry of entries) {
    if (!isCredentialHeaderName(entry.name)) continue;
    const current = credentialByName.get(entry.lowered);
    if (!current || entry.rank >= current.rank) {
      credentialByName.set(entry.lowered, entry);
    }
  }

  // info 按域分组：仅同一域内的不同凭据头互相淘汰
  const credentialsByDomain = new Map<CredentialDomain, NormalizedHeader[]>();
  for (const entry of credentialByName.values()) {
    const domain = credentialDomain(entry.lowered);
    const group = credentialsByDomain.get(domain) ?? [];
    group.push(entry);
    credentialsByDomain.set(domain, group);
  }

  // info 每个域保留最高优先级凭据，其余记入丢弃列表
  const winners: NormalizedHeader[] = [];
  const droppedCredentialHeaders: string[] = [];
  for (const domain of CREDENTIAL_DOMAIN_ORDER) {
    const group = credentialsByDomain.get(domain);
    if (!group || group.length === 0) continue;
    group.sort(compareCredential);
    winners.push(group[0]);
    for (const entry of group.slice(1)) droppedCredentialHeaders.push(entry.name);
  }

  const headers: Record<string, string> = {};
  for (const entry of [...merged.values(), ...winners]) {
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
