// info MCP 管理工具内置 Server
// info 暴露 mcp_install/mcp_uninstall，让模型在用户审批后自主接入或卸载 MCP server
// info 默认不自动批准（审批档），复用 McpService 与既有工具审批链路

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { McpServerStore } from '../../../../nodeServer/store/ai/mcp';
import {
  addMcpServer,
  connectMcpServer,
  getMcpRuntimeInfo,
  listMcpTools,
  refreshMcpToolRegistry,
  removeMcpServer,
} from '../../McpService';
import { createMcpAdminRuntimeState, runMcpInstall, runMcpUninstall } from './core';
import { isPlanAutonomousAllowed } from './autonomy';
import {
  MCP_INSTALL_TOOL_NAME,
  MCP_UNINSTALL_TOOL_NAME,
  type McpAdminAuditEntry,
  type McpAdminDeps,
  type McpAdminInstallInput,
  type McpAdminResult,
  type McpAdminUninstallInput,
} from './types';

// info 安装工具入参 schema（所有字段在核心校验层再次收敛）
const installInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .describe('MCP server 名称，需以字母或数字开头，仅允许字母数字与 _ . : -'),
    transport: z
      .enum(['stdio', 'sse', 'streamableHttp'])
      .describe('传输类型：stdio 本机进程 / sse / streamableHttp 远程'),
    command: z
      .string()
      .trim()
      .max(200)
      .optional()
      .describe('stdio 命令，仅允许 npx/uvx/node/python 等白名单可执行名，禁止路径与 shell 元字符'),
    args: z
      .array(z.string().max(1000))
      .max(50)
      .optional()
      .describe('stdio 参数，禁止 -y/--yes 等静默确认与 -e/--eval 等脚本执行参数'),
    env: z
      .record(z.string(), z.string())
      .optional()
      .describe('stdio 环境变量，禁止承载 token/password 等凭证'),
    url: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .describe('远程地址，必须为 https；本机回环允许 http 且须写 127.0.0.1'),
    headers: z
      .record(z.string(), z.string())
      .optional()
      .describe('远程请求头，禁止承载 Authorization/Cookie/token 等凭证'),
    scope: z
      .enum(['user', 'project'])
      .optional()
      .describe('安装作用域，当前仅支持 user'),
    autoStart: z
      .boolean()
      .optional()
      .describe('安装后是否自动启动握手，缺省 true'),
    timeoutMs: z
      .number()
      .int()
      .min(5000)
      .max(120000)
      .optional()
      .describe('握手与刷新超时毫秒，缺省 60000'),
  })
  .strict();

// info 卸载工具入参 schema（name 与 serverId 至少提供一个）
const uninstallInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional().describe('要卸载的 server 名称'),
    serverId: z.string().trim().min(1).max(200).optional().describe('要卸载的 server 唯一 ID'),
  })
  .strict();

// info 工具统一返回体
interface McpAdminToolResult {
  // info 兼容 MCP 工具返回的扩展字段
  [key: string]: unknown;
  // info 文本内容
  content: Array<{ type: 'text'; text: string }>;
  // info 失败标记
  isError?: boolean;
}

// info 审计写入（仅记录脱敏字段，凭证永不入日志）
function writeAudit(entry: McpAdminAuditEntry): void {
  aiLogger.info('[McpAdmin] MCP 自主安装审计', {
    auditId: entry.auditId,
    action: entry.action,
    name: entry.name,
    transport: entry.transport,
    command: entry.command,
    url: entry.url,
    scope: entry.scope,
    riskLevel: entry.riskLevel,
    approvalMode: entry.approvalMode,
    outcome: entry.outcome,
    errorCode: entry.errorCode,
    serverId: entry.serverId,
    toolCount: entry.toolCount,
    durationMs: entry.durationMs,
    timestamp: entry.timestamp,
  });
}

// info 共享运行时状态：并发去重与安装节流跨 server 实例生效
const sharedRuntimeState = createMcpAdminRuntimeState();

// info 真实依赖：全部复用 McpService 与持久层
const adminDeps: McpAdminDeps = {
  listServers: () => McpServerStore.getAll(),
  addServer: (params) => addMcpServer(params),
  removeServer: (serverId) => removeMcpServer(serverId),
  connectServer: (serverId) => connectMcpServer(serverId),
  refreshTools: () => refreshMcpToolRegistry(),
  listTools: (serverId) => listMcpTools(serverId),
  getRuntimeInfo: (serverId) => getMcpRuntimeInfo(serverId),
  audit: writeAudit,
  // info 全自主白名单判定：默认关闭，命中白名单才免审批，未命中仍走审批
  isAutonomousAllowed: (plan) => isPlanAutonomousAllowed(plan),
};

// info 将核心结果包装为 MCP 工具返回体
function toToolResult(result: McpAdminResult): McpAdminToolResult {
  const text = JSON.stringify(result);
  return result.ok
    ? { content: [{ type: 'text', text }] }
    : { content: [{ type: 'text', text }], isError: true };
}

// info 创建 MCP 管理工具 Server
export async function createMcpAdminServer(): Promise<McpServer> {
  const server = new McpServer(
    { name: 'mcp-admin', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 注册 mcp_install 工具（审批档：需用户确认后才执行）
  server.registerTool(
    MCP_INSTALL_TOOL_NAME,
    {
      description:
        '安装 MCP server 到应用托管库。默认安装前需要用户审批；' +
        '开启全自主档后，仅命中的白名单包名/URL/命令可免审批，未命中仍需审批；' +
        '禁止使用 -y/--yes 等静默确认参数与 -e/--eval 等脚本执行参数；' +
        'stdio 命令必须在白名单内，远程地址必须 https 或本机 127.0.0.1；' +
        '写入配置后会启动握手并刷新工具，任一步失败将回滚配置。',
      inputSchema: installInputSchema,
    },
    async (args) =>
      toToolResult(
        await runMcpInstall(args as McpAdminInstallInput, adminDeps, sharedRuntimeState),
      ),
  );

  // info 注册 mcp_uninstall 工具（审批档：需用户确认后才执行）
  server.registerTool(
    MCP_UNINSTALL_TOOL_NAME,
    {
      description:
        '从应用托管库卸载 MCP server。卸载前需要用户审批；' +
        '内置 server 与插件托管 server 不可卸载。',
      inputSchema: uninstallInputSchema,
    },
    async (args) =>
      toToolResult(
        await runMcpUninstall(args as McpAdminUninstallInput, adminDeps, sharedRuntimeState),
      ),
  );

  return server;
}

// info 工具名导出（供注册与测试引用）
export { MCP_INSTALL_TOOL_NAME, MCP_UNINSTALL_TOOL_NAME };
