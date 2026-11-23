// info 将本仓 MCP server 配置转换为 host spec
// info stdio 配置没有 cwd 字段，默认使用会话工作目录；env 与进程环境合并为子进程环境
// info remote 配置映射为 http/sse spec；inMemory 内置 server 不进入 host

import path from 'node:path';
import type { McpServerConfig } from '../types';
import type { McpServerSpec } from './contract';

// info 转换选项
export interface McpSpecFromConfigOptions {
  // info stdio 工作目录，默认 process.cwd()
  cwd?: string;
  // info 默认 handshake 超时
  timeoutMs?: number;
}

// info 本仓配置转 host spec
export function mcpSpecFromConfig(
  config: McpServerConfig,
  options: McpSpecFromConfigOptions = {},
): McpServerSpec {
  const timeoutMs = config.timeout ?? options.timeoutMs ?? 60000;
  if (config.transport === 'stdio') {
    if (!config.command) throw new Error(`MCP server "${config.name}" 缺少 command`);
    const env = config.env ?? {};
    return {
      transport: 'stdio',
      command: config.command,
      args: config.args ?? [],
      cwd: options.cwd ?? process.cwd(),
      env,
      spawnEnv: { ...stringEnv(process.env), ...env },
      timeoutMs,
      requestIdFormat: 'number',
    };
  }
  if (config.transport === 'sse' || config.transport === 'streamableHttp') {
    if (!config.baseUrl) throw new Error(`MCP server "${config.name}" 缺少 baseUrl`);
    return {
      transport: config.transport === 'sse' ? 'sse' : 'http',
      url: config.baseUrl,
      headers: config.headers ?? {},
      timeoutMs,
      requestIdFormat: 'number',
    };
  }
  throw new Error(`MCP server "${config.name}" 的 inMemory 传输不进入 host`);
}

// info 过滤进程环境中的非字符串值
function stringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key in env) {
    const value = env[key];
    if (typeof value === 'string') result[key] = value;
  }
  return result;
}

// info 默认 stdio cwd：启动目录的绝对路径
export function defaultMcpHostCwd(): string {
  return path.resolve(process.cwd());
}
