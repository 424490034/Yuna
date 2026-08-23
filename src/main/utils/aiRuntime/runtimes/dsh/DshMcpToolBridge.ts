// info 将运行时中立的 MCP server 桥接为宿主分发的 dsh 原生工具
// info 通过 InMemoryTransport 将每个 AgentMcpServer 的 McpServer 实例
// info 二次桥接为 MCP Client，listTools 后投影为 BridgeToolDescriptor 集合
// info 工具命名遵循 mcp__<server>__<tool> 规约（即修复 unknown tool 报错的核心投影层）

import { createHash } from 'node:crypto';

import type { BridgeToolCallResult, BridgeToolDescriptor } from '@yuan-platform/dsh-bridge';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';

import { aiLogger } from '../../../logger';
import type { AgentMcpServer } from '../agentMcpServers';
import { dshToolResultErrorText, projectDshToolResult } from './dshToolResultProjection';

// info 工具名身份冲突错误
class DshToolIdentityError extends Error {}

// info 单个工具绑定（client + MCP 原始工具名）
interface DshToolBinding {
  // info 所属 MCP client
  client: Client;
  // info MCP wire 原始工具名
  rawName: string;
}

// info dsh 工具桥对象
export interface DshMcpToolBridge {
  // info 投影后的工具描述符集合（注入 bridge 插件）
  tools: BridgeToolDescriptor[];
  // info 按投影名调用工具
  callTool(name: string, args: unknown, signal?: AbortSignal): Promise<BridgeToolCallResult>;
  // info 关闭全部 client
  close(): Promise<void>;
}

// info 工具桥构建选项
export interface DshMcpToolBridgeOptions {
  // info Agent 数据根目录（二进制物化沙箱根）
  agentsDataRoot: string;
  // info 工具结果物化根目录
  toolResultRoot: string;
}

// info 驼峰转换（用于不可直接保留的工具名归一化）
function toCamelCase(value: string): string {
  return value
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((word, index) =>
      index === 0 ? word.toLowerCase() : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join('');
}

// info 构建投影工具名：MCP wire 名安全时原样保留，归一化损失后附加稳定哈希
export function buildDshMcpToolName(serverName: string, toolName: string): string {
  const wireName = `mcp__${serverName}__${toolName}`;
  // info 安全模式：字母/下划线开头，最长 63 字符，允许连字符
  if (/^[A-Za-z_][A-Za-z0-9_-]{0,62}$/.test(wireName)) return wireName;

  // info 归一化前缀 + sha256 前 12 位十六进制，保证稳定且无碰撞歧义
  const prefix = `mcp__${toCamelCase(serverName)}__${toCamelCase(toolName)}`.replace(/[^A-Za-z0-9_-]/g, '');
  const hash = createHash('sha256').update(`${serverName}\0${toolName}`).digest('hex').slice(0, 12);
  const safePrefix = /^[A-Za-z_]/.test(prefix) ? prefix : `mcp_${prefix}`;
  return `${safePrefix.slice(0, 50)}_${hash}`;
}

// info 将每个运行时中立 MCP server 适配为宿主分发的 dsh 原生工具
export async function buildDshMcpToolBridge(
  servers: Record<string, AgentMcpServer>,
  options: DshMcpToolBridgeOptions,
): Promise<DshMcpToolBridge> {
  const clients: Client[] = [];
  const tools: BridgeToolDescriptor[] = [];
  const bindings = new Map<string, DshToolBinding>();

  for (const [serverId, server] of Object.entries(servers)) {
    // info InMemory 成对传输：client 端归桥，server 端归 McpServer 实例
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: `yuan-dsh-${serverId}`, version: '1.0.0' }, { capabilities: {} });
    try {
      await server.instance.connect(serverTransport);
      await client.connect(clientTransport);
      const result = await client.listTools();
      const serverNames = new Set<string>();
      const serverTools = result.tools.map((tool) => ({
        descriptor: toBridgeDescriptor(server.name, tool),
        rawName: tool.name,
      }));
      // info 投影名冲突检测（同 server 内 + 跨 server 已绑定集合）
      for (const { descriptor } of serverTools) {
        if (bindings.has(descriptor.name) || serverNames.has(descriptor.name)) {
          throw new DshToolIdentityError(`重复的 dsh 工具名: ${descriptor.name}`);
        }
        serverNames.add(descriptor.name);
      }
      clients.push(client);
      for (const { descriptor, rawName } of serverTools) {
        tools.push(descriptor);
        bindings.set(descriptor.name, { client, rawName });
      }
    } catch (error) {
      await client.close().catch(() => undefined);
      if (error instanceof DshToolIdentityError) {
        // info 身份冲突为致命错误：关闭全部已连接 client 后抛出
        await Promise.allSettled(clients.map((connected) => connected.close()));
        throw error;
      }
      aiLogger.warn(`[DshMcpToolBridge] 跳过不可用的 MCP server: ${serverId}`, String(error));
    }
  }

  return {
    tools,
    async callTool(name, args, signal) {
      const binding = bindings.get(name);
      if (!binding) throw new Error(`未知的 dsh 工具: ${name}`);
      const result = (await binding.client.callTool(
        { name: binding.rawName, arguments: toToolArguments(args) },
        undefined,
        signal ? { signal } : undefined,
      )) as CallToolResult;
      // info 错误结果仅提取文本，绝不物化二进制
      if (result.isError) throw new Error(dshToolResultErrorText(result.content, binding.rawName));
      const text = await projectDshToolResult(result.content, binding.rawName, {
        ...options,
        ...(signal ? { signal } : {}),
      });
      return { text, ...(result.structuredContent === undefined ? {} : { data: result.structuredContent }) };
    },
    async close() {
      await Promise.allSettled(clients.map((client) => client.close()));
    },
  };
}

// info MCP Tool → BridgeToolDescriptor 投影
function toBridgeDescriptor(serverName: string, tool: Tool): BridgeToolDescriptor {
  return {
    name: buildDshMcpToolName(serverName, tool.name),
    description: tool.description ?? '',
    inputSchema: tool.inputSchema as Record<string, unknown>,
  };
}

// info 归一化工具入参为对象（非对象入参回退空对象）
function toToolArguments(args: unknown): Record<string, unknown> {
  return typeof args === 'object' && args !== null && !Array.isArray(args) ? (args as Record<string, unknown>) : {};
}
