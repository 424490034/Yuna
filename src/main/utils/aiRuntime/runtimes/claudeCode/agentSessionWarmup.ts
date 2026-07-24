// info Claude Agent SDK 会话预热辅助函数
// info 提供连接配置签名推导和重建功能
// info 用于判断是否需要重建连接（基于配置变化检测）
// info 包含凭证指纹、MCP 定义快照和运行时设置合并

import { createHash } from 'crypto';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { aiLogger } from '../../../logger';
import type { ConnectionConfigFacts } from './types';
// info 使用动态 import 避免 Jest 测试中 electron-store 的 ESM 兼容性问题
// info 这些模块仅在运行时执行 buildClaudeCodeQueryRequestForAgentSession 等新函数时加载
// info 类型导入不影响测试环境
import type { McpServerConfig } from '../../mcp/types';
import type { ToolPolicyRule } from '../../../ai/tools/_shared/approvalTypes';
import type { RouteFacts, RouteDecisionParams } from './settingsBuilder';

const logger = aiLogger;

// info 系统提示词签名的最大截取长度
const SYSTEM_PROMPT_SIGNATURE_LIMIT = 100;

// info 从 SDK Options 推导连接配置事实
// info 提取关键字段用于签名生成
export function deriveConnectionConfig(options: Options): ConnectionConfigFacts {
  const systemPromptPrefix = extractSystemPromptPrefix(options.systemPrompt);

  return {
    cwd: options.cwd ?? process.cwd(),
    model: options.model ?? 'unknown',
    permissionMode: String(options.permissionMode ?? ''),
    systemPromptPrefix,
    maxTurns: options.maxTurns,
  };
}

// info 从配置事实重建连接签名
// info 用于比较新旧配置是否一致，决定是否需要重建连接
export function rebuildSignature(facts: ConnectionConfigFacts): string {
  const payload = {
    cwd: facts.cwd,
    model: facts.model,
    permissionMode: facts.permissionMode,
    systemPrompt: facts.systemPromptPrefix,
    maxTurns: facts.maxTurns,
  };

  return JSON.stringify(payload);
}

// info 比较两个签名是否一致
// info 返回 true 表示连接配置未变化，无需重建
export function isSameSignature(sig1: string, sig2: string): boolean {
  return sig1 === sig2;
}

// info 从 SDK Options 提取系统提示词前缀用于签名
// info 支持 string / string[] / preset 对象三种形态
export function extractSystemPromptPrefix(
  systemPrompt: Options['systemPrompt'],
): string {
  if (!systemPrompt) {
    return '';
  }

  let text: string;

  if (typeof systemPrompt === 'string') {
    text = systemPrompt;
  } else if (Array.isArray(systemPrompt)) {
    text = systemPrompt.join('\n');
  } else {
    // info preset 类型：仅取 append 字段参与签名
    text = (systemPrompt as { append?: string }).append ?? '';
  }

  // info 截取前 100 字符
  return text.length > SYSTEM_PROMPT_SIGNATURE_LIMIT
    ? text.slice(0, SYSTEM_PROMPT_SIGNATURE_LIMIT)
    : text;
}

// info 检测连接配置是否发生变化
// info 用于在 reconcile 时判断是否需要重建连接
export function hasConnectionConfigChanged(
  oldFacts: ConnectionConfigFacts | null,
  newFacts: ConnectionConfigFacts,
): boolean {
  if (!oldFacts) {
    return true;
  }

  const oldSig = rebuildSignature(oldFacts);
  const newSig = rebuildSignature(newFacts);

  return !isSameSignature(oldSig, newSig);
}

// info 记录连接配置变更日志
// info 用于调试和审计
export function logConnectionConfigChange(
  oldFacts: ConnectionConfigFacts | null,
  newFacts: ConnectionConfigFacts,
): void {
  if (!oldFacts) {
    logger.info('[agentSessionWarmup] 首次连接配置', {
      cwd: newFacts.cwd,
      model: newFacts.model,
      permissionMode: newFacts.permissionMode,
    });
    return;
  }

  const changes: string[] = [];
  if (oldFacts.cwd !== newFacts.cwd) changes.push('cwd: ' + oldFacts.cwd + ' → ' + newFacts.cwd);
  if (oldFacts.model !== newFacts.model) changes.push('model: ' + oldFacts.model + ' → ' + newFacts.model);
  if (oldFacts.permissionMode !== newFacts.permissionMode) changes.push('permissionMode: ' + oldFacts.permissionMode + ' → ' + newFacts.permissionMode);
  if (oldFacts.systemPromptPrefix !== newFacts.systemPromptPrefix) changes.push('systemPrompt: changed');
  if (oldFacts.maxTurns !== newFacts.maxTurns) changes.push('maxTurns: ' + oldFacts.maxTurns + ' → ' + newFacts.maxTurns);

  if (changes.length > 0) {
    logger.info('[agentSessionWarmup] 连接配置已变更，需要重建连接', {
      changes: changes.join(', '),
    });
  }
}

// info ============ ToolPolicyFacts 工具策略事实 ============

// info 工具策略事实（用于 reconcile 热更新比较）
export interface ToolPolicyFacts {
  // info 权限模式
  permissionMode: string | null;
  // info 禁用工具列表
  disabledTools: string[];
  // info MCP 服务器标识列表（用于判断 MCP 配置是否变化）
  mcps: string[];
}

// info 比较两个工具策略事实是否相等
// info 用于在 reconcile 时判断是否需要更新策略
export function toolPolicyFactsEqual(a: ToolPolicyFacts, b: ToolPolicyFacts): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

// info 从 SDK Options 推导工具策略事实
// info 提取 permissionMode、disabledTools 和 MCP 服务器列表
export function deriveToolPolicyFacts(options: Options): ToolPolicyFacts {
  const mcpServers = options.mcpServers as Record<string, unknown> | undefined;
  const mcps = mcpServers
    ? Object.keys(mcpServers).sort()
    : [];

  return {
    permissionMode: (options.permissionMode as string) ?? null,
    disabledTools: (options as Options & { disallowedTools?: string[] }).disallowedTools ?? [],
    mcps,
  };
}

// info ============ 凭证指纹 (credential fingerprinting) ============

// info 计算凭证材料的 SHA-256 指纹
// info 用于标识路由的认证身份，独立于密钥轮换
// info 直接路由：hash 提供商的已启用密钥 SET（轮换不可见，增删改变化）
// info 网关路由：hash 稳定的安装密钥
// info external-cli 路由：无密钥，返回固定值 'external-cli'
export function fingerprintCredentials(material: string[]): string {
  return createHash('sha256')
    .update(JSON.stringify([...material].sort()))
    .digest('hex');
}

// info ============ MCP 定义快照 (MCP definition snapshots) ============

// info MCP 服务器快照映射
// info 键为 MCP ID，值为服务器配置对象
export interface McpServerSnapshot {
  id: string;
  name: string;
  type: string;
  command?: string;
  args?: string[];
  baseUrl?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  isActive?: boolean;
}

// info 推导 MCP 定义事实
// info 从 McpServerConfig 列表提取关键字段用于签名
// info 返回可序列化的事实数组，用于连接配置比较
export function deriveMcpDefinitionFacts(
  mcpConfigs?: import('../../mcp/types').McpServerConfig[],
): unknown[] {
  if (!mcpConfigs || mcpConfigs.length === 0) {
    return [];
  }

  return [...mcpConfigs]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((server) => ({
      mcpId: server.id,
      name: server.name,
      type: server.transport,
      command: server.command ?? null,
      args: server.args ?? null,
      baseUrl: server.baseUrl ?? null,
      env: Object.entries(server.env ?? {}).sort(([a], [b]) => a.localeCompare(b)),
      isActive: server.isActive ?? true,
    }));
}

// info 捕获 MCP 服务器快照
// info 从 McpServerConfig 列表构建快照映射
// info 用于在构建查询请求时捕获当前 MCP 配置状态
export function captureMcpServerSnapshots(
  mcpConfigs?: import('../../mcp/types').McpServerConfig[],
): Map<string, McpServerSnapshot> {
  const snapshots = new Map<string, McpServerSnapshot>();

  if (!mcpConfigs) {
    return snapshots;
  }

  for (const config of mcpConfigs) {
    snapshots.set(config.id, {
      id: config.id,
      name: config.name,
      type: config.transport,
      command: config.command,
      args: config.args,
      baseUrl: config.baseUrl,
      env: config.env,
      isActive: config.isActive,
    });
  }

  return snapshots;
}

// info ============ Agent Session 查询请求构建 ============

// info 查询请求参数
// info 包含从数据库/配置构建 SDK Options 所需的全部信息
export interface QueryRequestParams {
  // info 会话 ID
  sessionId: string;
  // info Agent ID
  agentId: string;
  // info 工作目录
  cwd: string;
  // info 权限模式
  permissionMode: string;
  // info 系统提示词
  systemPrompt?: string;
  // info MCP 服务器配置
  mcpConfigs?: McpServerConfig[];
  // info 额外环境变量
  extraEnv?: Record<string, string | undefined>;
  // info 模型标识
  model?: string;
  // info Plan 模式指令
  planModeInstructions?: string;
  // info 是否启用外部渠道模式
  channelMode?: boolean;
  // info 技能白名单
  skills?: string[];
  // info 工具策略规则
  toolPolicyRules?: ToolPolicyRule[];
  // info 模型声明的上下文窗口大小
  declaredContextWindow?: number;
}

// info 解析运行时路由
// info 根据提供者协议和配置，决定 direct/gateway/external-cli 路由
export async function resolveClaudeCodeRuntimeRoute(
  params: RouteDecisionParams,
): Promise<RouteFacts> {
  logger.info('[agentSessionWarmup] 解析运行时路由', {
    protocol: params.protocol,
    hasCredentials: params.hasCredentials,
    isExternalCli: params.isExternalCli,
  });

  // info 动态导入 settingsBuilder，避免 Jest 测试环境中的 ESM 兼容性问题
  const { deriveRouteFacts, resolveApiGatewayRuntime } = await import('./settingsBuilder');

  // info 使用 deriveRouteFacts 从参数推导路由
  const routeFacts = deriveRouteFacts(params);

  // info 如果是 gateway 路由，调用 resolveApiGatewayRuntime 获取网关地址
  if (routeFacts.routing === 'gateway') {
    try {
      const gatewayRuntime = await resolveApiGatewayRuntime();
      if (gatewayRuntime) {
        routeFacts.baseUrl = gatewayRuntime.baseUrl;
        routeFacts.apiKey = gatewayRuntime.apiKey;
      }
    } catch (error) {
      logger.error('[agentSessionWarmup] 解析网关运行时失败', { error });
    }
  }

  logger.info('[agentSessionWarmup] 路由解析完成', {
    routing: routeFacts.routing,
    hasBaseUrl: !!routeFacts.baseUrl,
    hasApiKey: !!routeFacts.apiKey,
  });

  return routeFacts;
}

// info 为 Agent Session 构建完整的 Claude Code 查询请求
// info 从数据库/配置构建完整的 SDK Options，包含：
// info - 路由推导（external-cli/gateway/direct）
// info - 会话设置构建（cwd、环境变量、MCP 服务器、工具权限、系统提示词）
// info - 预热包装
export async function buildClaudeCodeQueryRequestForAgentSession(
  params: QueryRequestParams,
): Promise<{ sdkOptions: Options; routeFacts: RouteFacts }> {
  const {
    cwd,
    permissionMode,
    systemPrompt,
    mcpConfigs,
    extraEnv,
    model,
    channelMode,
    skills,
    toolPolicyRules,
    declaredContextWindow,
  } = params;

  logger.info('[agentSessionWarmup] 构建 Agent Session 查询请求', {
    sessionId: params.sessionId,
    agentId: params.agentId,
    cwd,
    model,
  });

  // info 1. 解析运行时路由
  // 使用 as 类型断言，因为 model 是可选扩展字段
  const routeFacts = await resolveClaudeCodeRuntimeRoute({
    model,
  } as Parameters<typeof resolveClaudeCodeRuntimeRoute>[0]);

  // info 2. 构建会话设置（动态导入，避免 Jest 测试环境兼容性问题）
  const { buildClaudeCodeSessionSettings } = await import('./settingsBuilder');
  const settings = await buildClaudeCodeSessionSettings({
    cwd,
    routeFacts,
    mcpConfigs,
    permissionMode,
    systemPrompt,
    model,
    extraEnv,
    declaredContextWindow,
    channelMode,
    skills,
    toolPolicyRules,
  });

  // info 3. 将设置转换为 SDK Options 格式
  const sdkOptions: Options = {
    cwd: settings.cwd,
    env: settings.env,
    mcpServers: settings.mcpServers as unknown as Record<string, import('@anthropic-ai/claude-agent-sdk').McpServerConfig> | undefined,
    canUseTool: settings.canUseTool,
    hooks: settings.hooks,
    permissionMode: settings.permissionMode as Options['permissionMode'],
    systemPrompt: settings.systemPrompt,
    model: settings.model,
  };

  return { sdkOptions, routeFacts };
}

// info 为 Agent Session 构建预热查询请求
// info 在预热时使用，省略非必要的配置项，降低预热开销
export async function buildClaudeCodeWarmQueryRequestForAgentSession(
  params: QueryRequestParams,
): Promise<{ sdkOptions: Options; routeFacts: RouteFacts }> {
  // info 1. 调用 buildClaudeCodeQueryRequestForAgentSession 构建完整请求
  const { sdkOptions, routeFacts } = await buildClaudeCodeQueryRequestForAgentSession(params);

  // info 2. 使用 stripWarmQueryOptions 精简 options
  // info 移除 canUseTool、hooks、abortController 等非必要字段
  const { stripWarmQueryOptions } = await import('./ClaudeCodeWarmQueryManager');
  const warmOptions = stripWarmQueryOptions(sdkOptions);

  logger.info('[agentSessionWarmup] 预热查询请求构建完成', {
    sessionId: params.sessionId,
    routing: routeFacts.routing,
  });

  return { sdkOptions: warmOptions, routeFacts };
}

// info ============ 运行时设置合并 (runtime settings merge) ============

// info 运行时设置合并接口
export interface RuntimeSettingsInput {
  // info 工作目录
  cwd: string;
  // info 环境变量
  env: Record<string, string | undefined>;
  // info MCP 服务器配置
  mcpServers: Record<string, unknown> | undefined;
  // info 系统提示词
  systemPrompt: string;
  // info 权限模式
  permissionMode: string;
  // info 模型
  model?: string;
  // info 允许的工具列表
  allowedTools?: string[];
  // info 禁用的工具列表
  disallowedTools?: string[];
  // info 技能白名单
  skills?: string[];
  // info 工具权限回调
  canUseTool?: unknown;
  // info PreToolUse hooks
  hooks?: unknown;
}

// info 运行时路由信息
export interface RuntimeRouteInfo {
  // info 路由方式
  routing: 'direct' | 'gateway' | 'external-cli';
  // info API base URL
  baseUrl?: string;
  // info API Key
  apiKey?: string;
  // info 模型标识
  model?: string;
  // info 模型 ID 列表（primary/opus/sonnet/haiku）
  modelIds?: {
    primary: string;
    opus?: string;
    sonnet?: string;
    haiku?: string;
  };
}

// info 合并运行时设置
// info 将路由信息（baseUrl、apiKey、modelIds）注入到会话设置的环境变量中
// info 确保 SDK 运行时使用正确的路由配置
export function mergeRuntimeSettings(
  settings: RuntimeSettingsInput,
  route: RuntimeRouteInfo,
): RuntimeSettingsInput {
  const env = {
    ...settings.env,
    // info 注入模型路由环境变量
    ...(route.modelIds?.primary
      ? { ANTHROPIC_MODEL: route.modelIds.primary }
      : {}),
    ...(route.modelIds?.opus
      ? { ANTHROPIC_DEFAULT_OPUS_MODEL: route.modelIds.opus }
      : {}),
    ...(route.modelIds?.sonnet
      ? { ANTHROPIC_DEFAULT_SONNET_MODEL: route.modelIds.sonnet }
      : {}),
    ...(route.modelIds?.haiku
      ? { ANTHROPIC_DEFAULT_HAIKU_MODEL: route.modelIds.haiku }
      : {}),
    // info 注入认证凭据
    ...(route.apiKey
      ? {
          ANTHROPIC_API_KEY: route.apiKey,
          ANTHROPIC_AUTH_TOKEN: route.apiKey,
        }
      : {}),
    // info 注入 base URL
    ...(route.baseUrl ? { ANTHROPIC_BASE_URL: route.baseUrl } : {}),
  };

  return {
    ...settings,
    env,
    // info 使用路由中的模型（如果设置了）
    model: route.model ?? settings.model,
  };
}

// info 解析 Claude Code 推理选项
// info 根据模型 ID 和提供商配置，解析推理预算和温度参数
export function resolveClaudeCodeThinkingOptions(options?: {
  model?: string;
  reasoningEffort?: 'low' | 'medium' | 'high';
  budgetTokens?: number;
  temperature?: number;
}): { budgetTokens?: number; temperature?: number } | undefined {
  // info 如果没有指定推理选项，返回 undefined（使用 SDK 默认值）
  if (!options?.reasoningEffort && !options?.budgetTokens) {
    return undefined;
  }

  // info 根据 reasoningEffort 映射 budgetTokens
  let budgetTokens = options.budgetTokens;
  if (!budgetTokens && options.reasoningEffort) {
    switch (options.reasoningEffort) {
      case 'low':
        budgetTokens = 1024;
        break;
      case 'medium':
        budgetTokens = 4096;
        break;
      case 'high':
        budgetTokens = 16384;
        break;
    }
  }

  // info 返回推理选项
  return {
    budgetTokens,
    temperature: options.temperature ?? 0,
  };
}