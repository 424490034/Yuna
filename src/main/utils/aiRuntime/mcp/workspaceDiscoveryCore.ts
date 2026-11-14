/**
 * 工作区 MCP 配置发现内核
 *
 * 口径：
 * - 支持顶级 `mcpServers`、顶级 `servers`、`mcp.servers` 三种承载结构；
 * - 传输类型按声明与字段推断，缺命令与 URL 的条目视为非法并丢弃；
 * - 合并时同名首见优先，与既有配置同名的一律跳过（不覆盖用户配置）。
 */

/** 工作区 MCP 配置文件候选路径（按优先级从高到低） */
export const WORKSPACE_MCP_CONFIG_PATHS: readonly string[] = [
  '.mcp.json',
  '.vscode/mcp.json',
  '.claude/mcp.json',
  '.cursor/mcp.json',
  '.opencode/mcp.json',
];

/** 发现到的 MCP server 条目（尚未落库） */
export interface DiscoveredMcpServer {
  /** server 名称（配置键） */
  name: string;
  /** 传输类型 */
  transport: 'stdio' | 'sse' | 'streamableHttp';
  /** stdio 启动命令 */
  command?: string;
  /** stdio 启动参数 */
  args: string[];
  /** stdio 环境变量 */
  env: Record<string, string>;
  /** 远程 server 地址 */
  baseUrl?: string;
  /** 远程 server 请求头 */
  headers: Record<string, string>;
  /** 来源配置文件（工作区相对路径） */
  configPath: string;
}

/** 合并结果 */
export interface DiscoveredMergeResult {
  /** 可导入条目（同名首见） */
  accepted: DiscoveredMcpServer[];
  /** 被跳过条目及原因 */
  skipped: Array<{ name: string; reason: 'duplicate' | 'existing' }>;
}

/** 名称归一（去首尾空白并转小写，用于同名判定） */
export function normalizeMcpServerName(name: string): string {
  return name.trim().toLowerCase();
}

/** 对象判定（排除数组与 null） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取字符串映射（非对象或值非字符串的项丢弃） */
function toStringMap(value: unknown): Record<string, string> {
  if (!isRecord(value)) {
    return {};
  }
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'string') {
      out[key] = raw;
    }
  }
  return out;
}

/** 读取字符串数组（非数组返回空） */
function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

/** 提取 server 映射（依次尝试 mcpServers、servers、mcp.servers） */
export function extractMcpServerMap(raw: unknown): Record<string, unknown> {
  if (!isRecord(raw)) {
    return {};
  }
  if (isRecord(raw.mcpServers)) {
    return raw.mcpServers;
  }
  if (isRecord(raw.servers)) {
    return raw.servers;
  }
  if (isRecord(raw.mcp) && isRecord(raw.mcp.servers)) {
    return raw.mcp.servers;
  }
  return {};
}

/** 按声明类型与字段推断传输类型 */
function resolveTransport(entry: Record<string, unknown>): 'stdio' | 'sse' | 'streamableHttp' {
  const declared = typeof entry.type === 'string' ? entry.type.toLowerCase() : '';
  if (declared.includes('sse')) {
    return 'sse';
  }
  if (declared.includes('http') || declared.includes('streamable')) {
    return 'streamableHttp';
  }
  if (typeof entry.command === 'string' && entry.command.trim().length > 0) {
    return 'stdio';
  }
  return 'streamableHttp';
}

/** 单条配置归一（缺命令与 URL 视为非法） */
export function normalizeMcpServerEntry(params: {
  name: string;
  entry: unknown;
  configPath: string;
}): DiscoveredMcpServer | null {
  const name = params.name.trim();
  if (!name || !isRecord(params.entry)) {
    return null;
  }
  const transport = resolveTransport(params.entry);
  const command = typeof params.entry.command === 'string' ? params.entry.command.trim() : '';
  const rawUrl = params.entry.url ?? params.entry.serverUrl ?? params.entry.baseUrl;
  const baseUrl = typeof rawUrl === 'string' ? rawUrl.trim() : '';
  if (transport === 'stdio' && !command) {
    return null;
  }
  if (transport !== 'stdio' && !baseUrl) {
    return null;
  }
  return {
    name,
    transport,
    ...(command ? { command } : {}),
    args: toStringArray(params.entry.args),
    env: toStringMap(params.entry.env),
    ...(baseUrl ? { baseUrl } : {}),
    headers: toStringMap(params.entry.headers),
    configPath: params.configPath,
  };
}

/** 解析单个配置文件文本（JSON 非法或结构不符返回空数组） */
export function parseWorkspaceMcpConfig(params: {
  raw: string;
  configPath: string;
}): DiscoveredMcpServer[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.raw);
  } catch {
    return [];
  }
  const map = extractMcpServerMap(parsed);
  const out: DiscoveredMcpServer[] = [];
  for (const [name, entry] of Object.entries(map)) {
    const normalized = normalizeMcpServerEntry({ name, entry, configPath: params.configPath });
    if (normalized) {
      out.push(normalized);
    }
  }
  return out;
}

/** 合并发现条目（同名首见优先；与既有配置重名跳过） */
export function mergeDiscoveredMcpServers(params: {
  discovered: readonly DiscoveredMcpServer[];
  existingNames: readonly string[];
}): DiscoveredMergeResult {
  const existing = new Set(params.existingNames.map(normalizeMcpServerName));
  const seen = new Set<string>();
  const accepted: DiscoveredMcpServer[] = [];
  const skipped: Array<{ name: string; reason: 'duplicate' | 'existing' }> = [];
  for (const entry of params.discovered) {
    const key = normalizeMcpServerName(entry.name);
    if (!key) {
      continue;
    }
    // info 既有配置同名：不覆盖用户手写配置
    if (existing.has(key)) {
      skipped.push({ name: entry.name, reason: 'existing' });
      continue;
    }
    // info 多来源重复：先扫描到的配置优先
    if (seen.has(key)) {
      skipped.push({ name: entry.name, reason: 'duplicate' });
      continue;
    }
    seen.add(key);
    accepted.push(entry);
  }
  return { accepted, skipped };
}
