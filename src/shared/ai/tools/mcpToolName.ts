// info MCP 工具名称构建工具
// info 与 cherry-studio 的 src/shared/ai/tools/mcpToolName.ts 对齐
// info 将 MCP Server 名称和工具名称转换为有效的 JavaScript 函数名

// info 将字符串转换为 camelCase，确保是有效的 JavaScript 标识符
export function toCamelCase(str: string): string {
  let result = str
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+(.)/g, (_, char) => char.toUpperCase())
    .replace(/[^a-zA-Z0-9]/g, '');

  if (result && !/^[a-zA-Z_]/.test(result)) {
    result = '_' + result;
  }

  return result;
}

export type McpToolNameOptions = {
  // info 名称前缀（如 'mcp__'）
  prefix?: string;
  // info server 和 tool 部分之间的分隔符
  delimiter?: string;
  // info 最终名称的最大长度
  maxLength?: number;
  // info 用于碰撞检测的可变 Set
  existingNames?: Set<string>;
};

// info 从 server 和 tool 名称构建有效的 JavaScript 函数名
export function buildMcpToolName(
  serverName: string | undefined,
  toolName: string,
  options: McpToolNameOptions = {},
): string {
  const { prefix = '', delimiter = '_', maxLength, existingNames } = options;

  const serverPart = serverName ? toCamelCase(serverName) : '';
  const toolPart = toCamelCase(toolName);
  const baseName = serverPart ? `${prefix}${serverPart}${delimiter}${toolPart}` : `${prefix}${toolPart}`;

  if (!existingNames) {
    return maxLength ? truncateToLength(baseName, maxLength) : baseName;
  }

  let name = maxLength ? truncateToLength(baseName, maxLength) : baseName;
  let counter = 1;

  while (existingNames.has(name)) {
    const suffix = String(counter);
    const truncatedBase = maxLength ? truncateToLength(baseName, maxLength - suffix.length) : baseName;
    name = `${truncatedBase}${suffix}`;
    counter++;
  }

  existingNames.add(name);
  return name;
}

function truncateToLength(str: string, maxLength: number): string {
  if (str.length <= maxLength) {
    return str;
  }
  return str.slice(0, maxLength).replace(/_+$/, '');
}

// info 生成唯一的函数名
export function generateMcpToolFunctionName(
  serverName: string | undefined,
  toolName: string,
  existingNames?: Set<string>,
): string {
  return buildMcpToolName(serverName, toolName, { existingNames });
}

const FUNCTION_CALL_TOOL_NAME_MAX_LENGTH = 63;
// info 截断时保留的 server 名称哈希后缀长度
const SERVER_DISAMBIGUATOR_LENGTH = 7;

// info FNV-1a 32 位哈希，生成 base36 格式的固定宽度字符串
function hashServerName(serverName: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < serverName.length; i++) {
    h ^= serverName.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36).padStart(SERVER_DISAMBIGUATOR_LENGTH, '0').slice(-SERVER_DISAMBIGUATOR_LENGTH);
}

// info 构建 MCP 工具调用的有效 JavaScript 函数名
// info 格式: mcp__{server}__{tool}（camelCase），最大 63 字符
export function buildFunctionCallToolName(serverName: string, toolName: string): string {
  const serverPart = serverName ? toCamelCase(serverName) : '';
  const toolPart = toCamelCase(toolName);
  const baseName = serverPart ? `mcp__${serverPart}__${toolPart}` : `mcp__${toolPart}`;
  if (baseName.length <= FUNCTION_CALL_TOOL_NAME_MAX_LENGTH) {
    return baseName;
  }
  const suffix = `_${hashServerName(serverName)}`;
  const body = truncateToLength(baseName, FUNCTION_CALL_TOOL_NAME_MAX_LENGTH - suffix.length);
  return `${body}${suffix}`;
}

export type McpFunctionCallToolNameParts = {
  serverPart: string;
  toolPart: string;
};

// info 解析 MCP 工具调用名称格式: mcp__{server}__{tool}
export function parseFunctionCallToolName(toolName: string): McpFunctionCallToolNameParts | null {
  if (!toolName.startsWith('mcp__')) return null;

  const rest = toolName.slice('mcp__'.length);
  const delimiterIndex = rest.lastIndexOf('__');
  if (delimiterIndex <= 0 || delimiterIndex >= rest.length - 2) return null;

  return {
    serverPart: rest.slice(0, delimiterIndex),
    toolPart: rest.slice(delimiterIndex + 2),
  };
}

// info 判断构建的 MCP 函数调用工具 ID 是否属于指定 server
export function isFunctionCallToolNameForServer(serverName: string, toolId: string): boolean {
  const serverPart = toCamelCase(serverName);
  if (toolId.startsWith(`mcp__${serverPart}__`)) return true;
  const suffix = `_${hashServerName(serverName)}`;
  if (!toolId.endsWith(suffix)) return false;
  const body = toolId.slice(0, toolId.length - suffix.length);
  const serverCore = `mcp__${serverPart}`;
  return serverCore.startsWith(body) || body.startsWith(serverCore);
}