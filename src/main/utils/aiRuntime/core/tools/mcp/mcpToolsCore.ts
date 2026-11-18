// info MCP 工具命名核心：mint/alias 管线
// info 单下划线拼接 + 消毒 + 64 上限截断 + base36 hash 后缀 + 冗余 server 前缀剥离 + 别名解析
// info 存量双下划线协议契约（toolRules.buildClaudeMcpToolName）保持不变，不受本模块影响

// info 严格校验器接受的工具名长度上限（OpenAI/Anthropic 64 字符限制）
const MAX_MCP_TOOL_NAME_LENGTH = 64;
// info 截断时附加的确定性 hash 后缀长度（base36）
const MCP_TOOL_NAME_HASH_LENGTH = 8;

// info FNV-1a 32bit hash（确定性；跨进程稳定，防同名漂移）
function fnv1a32(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36).padStart(7, '0').slice(0, MCP_TOOL_NAME_HASH_LENGTH);
}

// info 单段消毒：小写化 + 非法字符折叠为 _ + 连续 _ 合并 + 首尾 _ 剥离；全空时回退占位
// info keepDigits=false 为 legacy 变体（剥数字；用户配置按旧名书写时的 fail-closed 回退匹配）
function sanitizeMcpToolNamePart(value: string, fallback: string, keepDigits: boolean): string {
  const sanitized = value
    .toLowerCase()
    .replace(keepDigits ? /[^a-z0-9_]+/g : /[^a-z_]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return sanitized.length > 0 ? sanitized : fallback;
}

// info 超长截断：保留可读前缀 + 附加全名确定性 base36 hash 后缀（跨进程稳定，同名不漂移）
export function capMcpToolNameLength(name: string): string {
  if (name.length <= MAX_MCP_TOOL_NAME_LENGTH) return name;
  const hash = fnv1a32(name);
  const keep = MAX_MCP_TOOL_NAME_LENGTH - hash.length - 1;
  return `${name.slice(0, keep)}_${hash}`;
}

// info 共享铸造管线（keepDigits 选择消毒变体；当前/legacy 铸名只差字符类，规则漂移时别名同步漂移）
function mintMcpToolName(serverName: string, toolName: string, keepDigits: boolean): string {
  const sanitizedServerName = sanitizeMcpToolNamePart(serverName, 'server', keepDigits);
  const sanitizedToolName = sanitizeMcpToolNamePart(toolName, 'tool', keepDigits);

  // info 冗余 server 前缀剥离：server puppeteer + tool puppeteer_screenshot → mcp__puppeteer_screenshot
  const prefixWithUnderscore = `${sanitizedServerName}_`;
  let normalizedToolName = sanitizedToolName;
  if (normalizedToolName.startsWith(prefixWithUnderscore)) {
    normalizedToolName = normalizedToolName.slice(prefixWithUnderscore.length);
  }

  return capMcpToolNameLength(`mcp__${sanitizedServerName}_${normalizedToolName}`);
}

// info 铸造 MCP 工具注册名：mcp__<server>_<tool>（单下划线；消毒+截断+hash）
export function createMcpToolName(serverName: string, toolName: string): string {
  return mintMcpToolName(serverName, toolName, true);
}

// info 铸造 legacy 工具名（剥数字变体；与现名不同才返回，供审批/配置回退匹配）
export function createLegacyMcpToolName(serverName: string, toolName: string): string | undefined {
  const legacyName = mintMcpToolName(serverName, toolName, false);
  const currentName = createMcpToolName(serverName, toolName);
  return legacyName !== currentName ? legacyName : undefined;
}

// info 别名候选（模型常按双下划线拼名——沿用 Claude 生态惯例的拼写漂移）：
// info 1. 每个 __ 作为 server/tool 边界重新铸名（重铸复现前缀剥离与 64 截断 hash；
// info    server 段消毒后不可能含 __，但模型常发原始 server 名可含，故每个 __ 都试）
// info 2. 整段后缀消毒（单分隔符但标点形态不同的名字，如 mcp__seedpatch-client_bank）
// info 候选依推导顺序排列；已注册名不产候选（幂等消毒，走精确匹配路径）
export function canonicalMcpToolNameCandidates(name: string): string[] {
  const prefix = 'mcp__';
  if (!name.startsWith(prefix)) return [];
  const suffix = name.slice(prefix.length);
  if (suffix.length === 0) return [];
  const candidates: string[] = [];
  const add = (candidate: string): void => {
    if (candidate !== name && !candidates.includes(candidate)) candidates.push(candidate);
  };

  // info 边界两侧非空才成候选（server '123' 确实注册为 mcp__server_<tool>，重铸复现该键）
  for (let boundary = suffix.indexOf('__'); boundary >= 0; boundary = suffix.indexOf('__', boundary + 1)) {
    const serverName = suffix.slice(0, boundary);
    const toolName = suffix.slice(boundary + 2);
    if (serverName.length > 0 && toolName.length > 0) {
      add(createMcpToolName(serverName, toolName));
    }
  }
  // info 整段后缀候选：无边界可重铸，但仍需 64 截断 hash 形态复现
  const sanitizedSuffix = sanitizeMcpToolNamePart(suffix, '', true);
  if (sanitizedSuffix.length > 0) {
    add(capMcpToolNameLength(`${prefix}${sanitizedSuffix}`));
  }
  return candidates;
}

// info 别名解析：候选逐一精确查找，唯一命中才返回（歧义别名不解析——
// info 两个边界都命中注册名时无法判定模型意图，宁可保持可恢复的 not found，
// info 防止执行模型未请求的 MCP 操作）。lookup 由调用方显式注入（限定解析集合）
export function resolveMcpToolAlias<T extends { readonly name: string }>(
  name: string,
  lookup: (candidate: string) => T | undefined,
): T | undefined {
  const matches: T[] = [];
  for (const candidate of canonicalMcpToolNameCandidates(name)) {
    const match = lookup(candidate);
    if (match !== undefined && !matches.some((seen) => seen.name === match.name)) matches.push(match);
  }
  return matches.length === 1 ? matches[0] : undefined;
}

// info 工具名长度上限(Anthropic function name 限制；legacy 双下划线契约)
const LEGACY_TOOL_NAME_MAX_LENGTH = 63;

// info 构建完整的工具名: mcp__<serverName>__<toolName>（旧双下划线契约；存量测试消费）
// info 超出 63 字符时截断主体并附加 hash 避免碰撞
export function buildToolName(serverName: string, toolName: string): string {
  const safeServerName = serverName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeToolName = toolName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const raw = `mcp__${safeServerName}__${safeToolName}`;
  if (raw.length <= LEGACY_TOOL_NAME_MAX_LENGTH) return raw;

  // info 截断主体,保留 server 名完整,用 hash 去重
  const hash = fnv1a32(raw).slice(0, 6);
  const prefix = `mcp__${safeServerName}__`;
  const maxBody = LEGACY_TOOL_NAME_MAX_LENGTH - prefix.length - hash.length - 1;
  return `${prefix}${safeToolName.slice(0, maxBody)}_${hash}`;
}

// info 判断给定工具名是否属于某 server（兼容三种注册命名方言）
// info 1. legacy 双下划线：mcp__<server>__<tool>（buildToolName；连字符/大小写保留）
// info 2. 单下划线 legacy 字符类：mcp__<server>_<tool>（连字符保留变体）
// info 3. omp mint 单下划线：mcp__<server>_<tool>（小写化+连字符折叠，见 sanitizeMcpToolNamePart）
export function isMcpToolForServer(
  toolName: string,
  serverName: string,
): boolean {
  const legacySafe = serverName.replace(/[^a-zA-Z0-9_-]/g, '_');
  const mintSafe = sanitizeMcpToolNamePart(serverName, 'server', true);
  const prefixes = [
    `mcp__${legacySafe}__`,
    `mcp__${legacySafe}_`,
    `mcp__${mintSafe}_`,
  ];
  return prefixes.some((prefix) => toolName.startsWith(prefix));
}

// info 工具列表稳定排序（防 prompt cache 失效）：按注册名全序排序（确定性顺序）
// info 用码元序比较而非 localeCompare：locale 排序依赖环境区域设置，跨进程/跨机器不稳定，
// info 任何重排都会打掉 Anthropic prompt cache 的 tools 断点
export function sortMcpToolsByName<T extends { name: string }>(tools: readonly T[]): T[] {
  return [...tools].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
