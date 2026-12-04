/**
 * 工作区 MCP 配置发现内核
 *
 * 口径：
 * - 支持顶级 `mcpServers`、顶级 `servers`、`mcp.servers` 三种承载结构；
 * - 传输类型按声明与字段推断，缺命令与 URL 的条目视为非法并丢弃；
 * - 跨来源去重与同名冲突语义统一由 capability 聚合层（capabilityShadowCore）承接，
 *   本文件只负责解析与归一，不再自带合并实现。
 */

import { parseJsonWithRepair } from '../../../../shared/ide/jsonParse';
import { parseCodexToml, stripJsonComments } from './mcpConfigFormats';

/** 工作区 MCP 配置文件候选路径（按优先级从高到低） */
export const WORKSPACE_MCP_CONFIG_PATHS: readonly string[] = [
  '.mcp.json',
  '.vscode/mcp.json',
  '.claude/mcp.json',
  '.claude.json',
  '.cursor/mcp.json',
  '.opencode/mcp.json',
  '.opencode/opencode.json',
  '.opencode/opencode.jsonc',
  'opencode.json',
  'opencode.jsonc',
  // info 无点前缀回退：低于所有具名来源
  'mcp.json',
];

/** 用户级 MCP 配置候选路径（相对用户主目录，按优先级从高到低） */
export const USER_MCP_CONFIG_PATHS: readonly string[] = [
  '.claude.json',
  '.config/opencode/opencode.json',
  '.config/opencode/opencode.jsonc',
  '.codex/config.toml',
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

/** 读取命令：支持字符串与数组（数组首项为命令，其余并入参数） */
function commandParts(value: unknown): { command: string; args: string[] } {
  if (Array.isArray(value)) {
    const items: unknown[] = value;
    const [head, ...tail] = items;
    if (typeof head === 'string' && head.trim().length > 0) {
      return { command: head.trim(), args: toStringArray(tail) };
    }
    return { command: '', args: [] };
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    // info 字符串命令不自动分词，剩余参数要求显式声明 args
    return { command: value.trim(), args: [] };
  }
  return { command: '', args: [] };
}

/** 按声明类型与字段推断传输类型 */
function resolveTransport(entry: Record<string, unknown>): 'stdio' | 'sse' | 'streamableHttp' {
  const declared = typeof entry.type === 'string' ? entry.type.toLowerCase() : '';
  if (declared.includes('sse')) {
    return 'sse';
  }
  if (declared.includes('http') || declared.includes('streamable') || declared === 'remote') {
    return 'streamableHttp';
  }
  if (declared === 'local' || declared === 'stdio') {
    return 'stdio';
  }
  if (commandParts(entry.command).command.length > 0) {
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
  const entry = params.entry;
  const transport = resolveTransport(entry);
  const commandPart = commandParts(entry.command);
  const command = commandPart.command;
  const rawUrl = entry.url ?? entry.serverUrl ?? entry.baseUrl ?? entry.httpUrl;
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
    args: [...commandPart.args, ...toStringArray(entry.args)],
    env: { ...toStringMap(entry.env), ...toStringMap(entry.environment), ...toStringMap(entry.envs) },
    ...(baseUrl ? { baseUrl } : {}),
    headers: { ...toStringMap(entry.headers), ...toStringMap(entry.http_headers) },
    configPath: params.configPath,
  };
}

/** 解析单个配置文件文本：JSON/JSONC 与 Codex TOML 分别处理 */
export function parseWorkspaceMcpConfig(params: {
  raw: string;
  configPath: string;
}): DiscoveredMcpServer[] {
  const lower = params.configPath.toLowerCase();
  let map: Record<string, unknown>;
  if (lower.endsWith('.toml')) {
    map = parseCodexToml(params.raw);
  } else {
    let parsed: unknown;
    try {
      parsed = parseJsonWithRepair<unknown>(stripJsonComments(params.raw));
    } catch {
      return [];
    }
    map = extractMcpServerMap(parsed);
  }
  const out: DiscoveredMcpServer[] = [];
  for (const [name, entry] of Object.entries(map)) {
    const normalized = normalizeMcpServerEntry({ name, entry, configPath: params.configPath });
    if (normalized) {
      out.push(normalized);
    }
  }
  return out;
}
