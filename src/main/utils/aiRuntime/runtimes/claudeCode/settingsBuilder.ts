// info Claude Agent SDK 会话设置构建器
// info 负责将 Agent 配置转换为 SDK session settings 对象

import { type Options } from '@anthropic-ai/claude-agent-sdk';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiLogger } from '../../../logger';
import { createSdkMcpServerInstance } from '../../mcp-bridge/createSdkMcpServerInstance';
import { buildToolPolicy, createCanUseToolCallback } from './agentTools';
import { toolApprovalRegistry } from './ToolApprovalRegistry';
import type { McpServerConfig } from '../../mcp/types';

const logger = aiLogger;

// info 路由事实：决定使用 direct/gateway/external-cli 路由
export interface RouteFacts {
  // info 路由方式：direct = 直接调用 Anthropic API，gateway = 通过网关转发，external-cli = 外部 CLI 进程
  routing: 'direct' | 'gateway' | 'external-cli';
  // info API base URL（direct 时指向 Anthropic，gateway 时指向网关）
  baseUrl?: string;
  // info API Key（direct 时使用）
  apiKey?: string;
  // info 模型标识
  model?: string;
}

// info 会话设置构建参数
export interface SessionSettingsParams {
  // info 当前工作目录（Agent 的工作目录）
  cwd: string;
  // info 模型路由信息
  routeFacts: RouteFacts;
  // info MCP 配置列表（用于构建 SDK 内联 MCP 服务器）
  mcpConfigs?: McpServerConfig[];
  // info 权限模式
  permissionMode?: string;
  // info 系统提示词（Plan 模式指令）
  systemPrompt?: string;
  // info 允许的工具列表
  allowedTools?: string[];
  // info 禁用的工具列表
  disallowedTools?: string[];
  // info 模型标识（覆盖路由中的模型）
  model?: string;
  // info 额外环境变量
  extraEnv?: Record<string, string | undefined>;
}

// info 根据进程平台 + 架构解析 Claude Code 可执行文件路径
// info 当前仅返回 undefined，由 SDK 自动选择内置二进制
export function resolveClaudeExecutablePath(): string | undefined {
  // info 优先使用 SDK 内置二进制，由 SDK 自动选择平台对应版本
  // info 若需要自定义路径，可通过 pathToClaudeCodeExecutable 选项传入
  return undefined;
}

// info 根据模型提供者协议决定 direct/gateway/external-cli 路由
// info 当前统一返回 direct 路由，网关路由需要用户配置网关地址
export function deriveRouteFacts(override?: {
  baseUrl?: string;
  apiKey?: string;
  model?: string;
}): RouteFacts {
  return {
    routing: 'direct',
    baseUrl: override?.baseUrl,
    apiKey: override?.apiKey,
    model: override?.model,
  };
}

// info 确保网关运行时（当前为占位实现）
// info 当使用 gateway 路由时，需要确保网关进程已启动
export async function resolveApiGatewayRuntime(): Promise<void> {
  // info 当前仅 direct 路由，无需网关
  // info 后续实现 gateway 路由时，在此启动/连接网关
  logger.info('[ClaudeCodeSettings] 使用 direct 路由，跳过网关解析');
}

// info 构建系统提示词（含 Plan 模式指令）
export function buildSystemPrompt(planModeInstructions?: string): string {
  const basePrompt = `你是一个 AI 编程助手，运行在 Plan 模式下。

## Plan 模式规则

1. 你必须先理解用户的需求，分析问题，制定计划，然后再执行
2. 在执行任何操作前，先向用户展示你的计划
3. 使用 read-only 工具进行探索和分析
4. 只有在获得用户明确批准后才能执行写入操作
5. 始终遵循用户的工作流程和代码规范`;

  if (planModeInstructions) {
    return `${basePrompt}\n\n## 自定义指令\n\n${planModeInstructions}`;
  }

  return basePrompt;
}

// info 构建 MCP 服务器配置映射
// info 遍历 Agent 的 MCP 配置列表，为每个配置创建 SDK 内联 MCP 服务器
export async function buildMcpServers(
  mcpConfigs?: McpServerConfig[],
): Promise<Record<string, unknown> | undefined> {
  if (!mcpConfigs || mcpConfigs.length === 0) {
    return undefined;
  }

  const servers: Record<string, unknown> = {};

  for (const config of mcpConfigs) {
    if (!config.isActive) {
      logger.info(`[ClaudeCodeSettings] 跳过未激活的 MCP 服务器: ${config.name}`);
      continue;
    }

    try {
      if (config.transport === 'inMemory' || config.builtinId) {
        // info 内存传输：创建 SDK 内联 MCP 桥接服务器
        const mcpId = config.id;
        const mcpServer: McpServer = await createSdkMcpServerInstance(mcpId);
        servers[config.name] = {
          type: 'sdk',
          name: config.name,
          instance: mcpServer,
        };
      } else if (config.transport === 'stdio' && config.command) {
        // info stdio 传输：直接传递命令和参数
        servers[config.name] = {
          command: config.command,
          args: config.args,
          env: config.env,
          ...(config.timeout ? { timeout: config.timeout } : {}),
        };
      } else if (config.baseUrl) {
        // info SSE/HTTP 传输：传递 baseUrl
        servers[config.name] = {
          type: 'sse',
          url: config.baseUrl,
          ...(config.headers ? { headers: config.headers } : {}),
        };
      }

      logger.info(`[ClaudeCodeSettings] 已添加 MCP 服务器: ${config.name}`);
    } catch (error) {
      logger.error(`[ClaudeCodeSettings] 创建 MCP 服务器失败: ${config.name}`, error);
    }
  }

  return Object.keys(servers).length > 0 ? servers : undefined;
}

// info 构建工具权限控制
// info 返回 canUseTool 回调、hooks 和 disallowedTools
export function buildToolPermissions(
  permissionMode: string,
): Pick<Options, 'canUseTool'> & { disallowedTools?: string[] } {
  const policy = buildToolPolicy(permissionMode);

  const canUseTool = createCanUseToolCallback(policy, toolApprovalRegistry);

  return {
    canUseTool: canUseTool as unknown as Options['canUseTool'],
  };
}

// info 主入口：构建 Claude Agent SDK 会话设置
// info 整合 cwd、环境变量、MCP 服务器、工具权限、系统提示词
export async function buildClaudeCodeSessionSettings(
  params: SessionSettingsParams,
): Promise<{
  cwd: string;
  env: Record<string, string | undefined>;
  mcpServers: Record<string, unknown> | undefined;
  canUseTool: Options['canUseTool'];
  permissionMode: string;
  systemPrompt: string;
  model?: string;
}> {
  const { cwd, routeFacts, mcpConfigs, permissionMode, systemPrompt, allowedTools, disallowedTools, model, extraEnv } = params;

  // info 构建环境变量
  const env: Record<string, string | undefined> = {
    ...process.env as Record<string, string | undefined>,
    ...extraEnv,
  };

  // info 模型路由环境变量
  if (routeFacts.baseUrl) {
    env.ANTHROPIC_BASE_URL = routeFacts.baseUrl;
  }
  if (routeFacts.apiKey) {
    env.ANTHROPIC_API_KEY = routeFacts.apiKey;
  }
  if (routeFacts.model) {
    env.ANTHROPIC_MODEL = routeFacts.model;
  }

  // info 构建 MCP 服务器
  const mcpServers = await buildMcpServers(mcpConfigs);

  // info 构建工具权限
  const toolPermissions = buildToolPermissions(permissionMode ?? 'plan');

  // info 构建系统提示词
  const finalSystemPrompt = systemPrompt ?? buildSystemPrompt();

  // info 构建 allowedTools 和 disallowedTools 配置
  // info SDK 的 Options 类型支持 tools 字段为 string[] 或 preset 对象
  // info 此处使用 allowedTools/disallowedTools 实现细粒度控制

  const result: {
    cwd: string;
    env: Record<string, string | undefined>;
    mcpServers: Record<string, unknown> | undefined;
    canUseTool: Options['canUseTool'];
    permissionMode: string;
    systemPrompt: string;
    model?: string;
    allowedTools?: string[];
    disallowedTools?: string[];
  } = {
    cwd,
    env,
    mcpServers,
    canUseTool: toolPermissions.canUseTool,
    permissionMode: permissionMode ?? 'plan',
    systemPrompt: finalSystemPrompt,
    model,
  };

  if (allowedTools && allowedTools.length > 0) {
    result.allowedTools = allowedTools;
  }
  if (disallowedTools && disallowedTools.length > 0) {
    result.disallowedTools = disallowedTools;
  }

  return result;
}