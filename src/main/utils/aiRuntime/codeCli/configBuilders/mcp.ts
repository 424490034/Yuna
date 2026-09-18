// info 平台 MCP 目录 → 各编码 CLI 配置投影（stdio/sse/streamableHttp 跨进程方言转换）

import type { McpServerConfig } from '../../mcp/types';
import { McpServerStore } from '../../../nodeServer/store/ai/mcp';
import { CodeCli } from '../../../../../shared/types/codeCli';
import type { CodeCliId } from '../../../../../shared/types/codeCli';
import { aiLogger } from '../../../logger';

// info 清洗 MCP 服务器名：仅保留字母数字、下划线、连字符，防止生成非法 server 键
function sanitizeMcpServerName(name: string): string {
  const sanitized = name
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
  return sanitized.length > 0 ? sanitized : 'mcp-server';
}

// info 平台 MCP 注入产物：对象映射方言（claude/codex/opencode/kimi/pi）用 map，数组方言（gemini/qwen）用 list
export interface PlatformMcpInjection {
  map?: Record<string, unknown>;
  list?: unknown[];
}

// info 读取平台 MCP 目录：仅活跃 server、清洗名称并消解重名（-2/-3 后缀），返回带稳定键名的条目列表
async function loadActiveMcpServers(): Promise<
  Array<{ key: string; config: McpServerConfig }>
> {
  let configs: McpServerConfig[];
  try {
    configs = await McpServerStore.getAll();
  } catch (error) {
    // info store 读取失败时告警而非静默，返回空列表不影响写入
    aiLogger.warn('[codeCli mcp] 平台 MCP 目录读取失败，跳过注入:', error);
    return [];
  }
  const usedKeys = new Set<string>();
  const entries: Array<{ key: string; config: McpServerConfig }> = [];
  for (const config of configs) {
    if (!config.isActive) continue;
    let key = sanitizeMcpServerName(config.name);
    if (usedKeys.has(key)) {
      const baseKey = key;
      let suffix = 2;
      while (usedKeys.has(key)) {
        key = `${baseKey}-${suffix}`;
        suffix += 1;
      }
    }
    usedKeys.add(key);
    entries.push({ key, config });
  }
  return entries;
}

// info Claude/Pi 方言：stdio 写 type:stdio，streamableHttp→http、sse→sse，headers 字段名
function projectServerClaude(config: McpServerConfig): Record<string, unknown> | null {
  if (config.transport === 'stdio') {
    if (!config.command) return null;
    return {
      type: 'stdio',
      command: config.command,
      args: config.args ?? [],
      ...(config.env && Object.keys(config.env).length > 0 ? { env: config.env } : {}),
    };
  }
  if (config.transport === 'sse' || config.transport === 'streamableHttp') {
    if (!config.baseUrl) return null;
    return {
      type: config.transport === 'streamableHttp' ? 'http' : 'sse',
      url: config.baseUrl,
      ...(config.headers && Object.keys(config.headers).length > 0
        ? { headers: config.headers }
        : {}),
    };
  }
  return null;
}

// info Codex/Kimi 方言（TOML mcp_servers 表）：无 type 字段，远程头字段名为 http_headers
function projectServerCodex(config: McpServerConfig): Record<string, unknown> | null {
  if (config.transport === 'stdio') {
    if (!config.command) return null;
    return {
      command: config.command,
      args: config.args ?? [],
      ...(config.env && Object.keys(config.env).length > 0 ? { env: config.env } : {}),
    };
  }
  if (config.transport === 'sse' || config.transport === 'streamableHttp') {
    if (!config.baseUrl) return null;
    return {
      url: config.baseUrl,
      ...(config.headers && Object.keys(config.headers).length > 0
        ? { http_headers: config.headers }
        : {}),
    };
  }
  return null;
}

// info OpenCode 方言（顶层 mcp）：local=stdio、remote=远程，headers 字段名
// info opencode schema 差异（与其余 CLI 不同）：local 条目 command 必须为完整 argv 数组
// info （"npx" 字符串 + args 分离会被校验拒绝 "Expected array"）、environment 字段名、enabled 必填
function projectServerOpenCode(config: McpServerConfig): Record<string, unknown> | null {
  if (config.transport === 'stdio') {
    if (!config.command) return null;
    return {
      type: 'local',
      command: [config.command, ...(config.args ?? [])],
      ...(config.env && Object.keys(config.env).length > 0
        ? { environment: config.env }
        : {}),
      enabled: true,
    };
  }
  if (config.transport === 'sse' || config.transport === 'streamableHttp') {
    if (!config.baseUrl) return null;
    return {
      type: 'remote',
      url: config.baseUrl,
      ...(config.headers && Object.keys(config.headers).length > 0
        ? { headers: config.headers }
        : {}),
      enabled: true,
    };
  }
  return null;
}

// info Gemini/Qwen 方言（mcpServers 数组条目）：stdio 写 command/args，远程写 url，名称字段为 name
function projectServerGeminiEntry(
  key: string,
  config: McpServerConfig,
): Record<string, unknown> | null {
  if (config.transport === 'stdio') {
    if (!config.command) return null;
    return {
      name: key,
      command: config.command,
      args: config.args ?? [],
      ...(config.env && Object.keys(config.env).length > 0 ? { env: config.env } : {}),
    };
  }
  if (config.transport === 'sse' || config.transport === 'streamableHttp') {
    if (!config.baseUrl) return null;
    return {
      name: key,
      url: config.baseUrl,
      ...(config.headers && Object.keys(config.headers).length > 0
        ? { httpHeaders: config.headers }
        : {}),
    };
  }
  return null;
}

// info 按方言构建平台 MCP 注入产物：未知 CLI 返回空对象（不注入）
export async function buildPlatformMcpForCli(
  cli: CodeCliId,
): Promise<PlatformMcpInjection> {
  const entries = await loadActiveMcpServers();
  if (entries.length === 0) return {};
  // info antigravity 凭据仅 env 注入、不写盘，无 MCP 注入链路
  if (cli === CodeCli.QWEN_CODE) {
    const list = entries
      .map(({ key, config }) => projectServerGeminiEntry(key, config))
      .filter((item): item is Record<string, unknown> => item !== null);
    return list.length > 0 ? { list } : {};
  }
  const projector =
    cli === CodeCli.OPENAI_CODEX || cli === CodeCli.KIMI_CODE
      ? projectServerCodex
      : cli === CodeCli.OPEN_CODE
        ? projectServerOpenCode
        : projectServerClaude;
  const map: Record<string, unknown> = {};
  for (const { key, config } of entries) {
    const projected = projector(config);
    if (projected) map[key] = projected;
  }
  return Object.keys(map).length > 0 ? { map } : {};
}

// info 合并 mcpServers：用户配置优先（平台同名 server 让步），返回合并结果（无内容时返回 undefined）
export function mergeMcpServers(
  userServers: Record<string, unknown> | undefined,
  platformServers: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  const merged: Record<string, unknown> = {
    ...(platformServers ?? {}),
    ...(userServers ?? {}),
  };
  return Object.keys(merged).length > 0 ? merged : undefined;
}

// info 合并 mcpServers 数组（Gemini/Qwen 方言）：按条目 name 去重，已有（磁盘用户配置）优先，返回合并数组
export function mergeMcpServerList(
  existingList: unknown[] | undefined,
  platformList: unknown[] | undefined,
): unknown[] {
  const result: unknown[] = [];
  const names = new Set<string>();
  for (const item of [...(existingList ?? []), ...(platformList ?? [])]) {
    // info 非 plain object 条目或缺少 name 的条目原样保留（无法去重判断）
    if (
      typeof item !== 'object' ||
      item === null ||
      Array.isArray(item) ||
      typeof (item as Record<string, unknown>).name !== 'string'
    ) {
      result.push(item);
      continue;
    }
    const name = (item as Record<string, unknown>).name as string;
    if (names.has(name)) continue;
    names.add(name);
    result.push(item);
  }
  return result;
}
