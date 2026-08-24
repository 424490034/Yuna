// info 运行时中立的 agent MCP server 抽象
// info 输出 Record<string, AgentMcpServer> 供多 runtime（claudeCode SDK / dsh bridge 等）桥接
// info 与 BuiltinMcpRegistry 的差异：本层按会话按需构建实例（非全局单例），
// info 与 cherry 的 per-session 构建语义一致，可被 DSH 工具桥投影为原生工具

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { McpServerConfig } from '../mcp/types';
import { aiLogger } from '../../logger';

// info 单个 agent 会话可用的 MCP server 描述
export interface AgentMcpServer {
  // info server 名称（投影为 mcp__<name>__<tool> 前缀）
  name: string;
  // info 已注册工具的 McpServer 实例
  instance: McpServer;
}

// info 构建参数
export interface BuildAgentMcpServersParams {
  // info 需要挂载的内置 server 名称集合（如 skills / filesystem 等）
  mountedServers: ReadonlySet<string>;
  // info 需要挂载的外部 server 配置（stdio/sse/streamableHttp，非 builtin）
  // info 每项经 createExternalMcpBridgeServer 投影为进程内代理 server
  externalServers?: ReadonlyArray<McpServerConfig>;
}

// info 内置名称 → builtinId 映射
const BUILTIN_NAME_TO_ID: Record<string, string> = {
  sequentialthinking: 'builtin.sequentialthinking',
  fetch: 'builtin.fetch',
  memory: 'builtin.memory',
  filesystem: 'builtin.filesystem',
  skills: 'builtin.skills',
  python: 'builtin.python',
  'brave-search': 'builtin.brave-search',
  'dify-knowledge': 'builtin.dify-knowledge',
  'didi-mcp': 'builtin.didi-mcp',
  browser: 'builtin.browser',
  'workspace-memory': 'builtin.workspace-memory',
  'yuna-tools': 'builtin.builtin-tools',
  'autonomy-tools': 'builtin.autonomy-tools',
  'cli-tools': 'builtin.cli-tools',
};

// info 构建会话级 MCP server 集合
// info builtin：从 BuiltinMcpRegistry 取已连接实例的 McpServer（server 端对象，可被 InMemoryTransport 二次桥接）
// info 外部 server：createExternalMcpBridgeServer 建进程内代理，工具调用经 McpClientRuntime 转发
// info BuiltinMcpRegistry / externalMcpBridge 延迟导入：其依赖链（undici 等）在部分 jest 测试环境不可用，仅在真实连接时加载
export function buildAgentMcpServers(
  params: BuildAgentMcpServersParams,
): Record<string, AgentMcpServer> {
  // info 延迟加载内置注册表（副作用：拉起 builtin 依赖链）
  // info require 而非 import：依赖链（undici 等）在部分 jest 测试环境不可用，需按需加载
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { BuiltinMcpRegistry } = require('../mcp/builtins/registry') as
    typeof import('../mcp/builtins/registry');
  // info 延迟加载外部桥接模块（依赖 McpClientRuntime）
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createExternalMcpBridgeServer } = require('./externalMcpBridge') as
    typeof import('./externalMcpBridge');

  const servers: Record<string, AgentMcpServer> = {};

  // info 大小写不敏感查找表（mountedServers 名称来源用户配置，大小写漂移时不至于静默丢失）
  const lowerNameToId = new Map<string, string>();
  for (const [key, id] of Object.entries(BUILTIN_NAME_TO_ID)) {
    lowerNameToId.set(key.toLowerCase(), id);
  }

  // info 已占用名称集合（外部 server 与 builtin 重名时外部让步）
  const usedNames = new Set<string>();

  for (const name of params.mountedServers) {
    const builtinId =
      BUILTIN_NAME_TO_ID[name] ?? lowerNameToId.get(name.toLowerCase());
    if (!builtinId || !BuiltinMcpRegistry.has(builtinId)) {
      continue;
    }
    try {
      const server = BuiltinMcpRegistry.getServer(builtinId);
      if (server) {
        servers[name] = { name, instance: server };
        usedNames.add(name.toLowerCase());
      }
    } catch {
      // info 单个 server 获取失败时跳过，不影响其余 server
    }
  }

  // info 外部 server 桥接：仅非 builtin 的跨进程传输（stdio/sse/streamableHttp）
  // info inMemory 属 builtin 路径；未信任的 stdio server 跳过（不绕过信任机制）
  for (const config of params.externalServers ?? []) {
    if (config.isBuiltin) continue;
    if (config.transport === 'inMemory') continue;
    if (config.transport === 'stdio' && !config.isTrusted) continue;
    const name = config.name.toLowerCase();
    if (usedNames.has(name)) continue;
    usedNames.add(name);
    try {
      servers[config.name] = {
        name: config.name,
        instance: createExternalMcpBridgeServer(config.id, config.name),
      };
    } catch (error) {
      // info 单个外部 server 桥接失败时跳过并告警，不影响其余 server
      aiLogger.warn(
        `[agentMcpServers] 外部 server 桥接失败: ${config.name}`,
        { error: String(error) },
      );
    }
  }

  return servers;
}
