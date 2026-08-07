// info Claude Agent SDK 会话预热辅助函数
// info 提供连接配置签名推导和重建功能
// info 用于判断是否需要重建连接（基于配置变化检测）
// info 包含凭证指纹、MCP 定义快照和运行时设置合并

import { createHash } from 'crypto';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { aiLogger } from '../../../logger';
import type { ConnectionConfigFacts, ConnectionConfigChangeResult } from './types';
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
// info 仅提取 rebuild 维度字段（cwd/model/systemPrompt/maxTurns/skills/mcp 定义/env/凭证）
// info permissionMode 等可热更新字段通过 deriveToolPolicyFacts 单独获取
export function deriveConnectionConfig(options: Options): ConnectionConfigFacts {
  const systemPromptPrefix = extractSystemPromptPrefix(options.systemPrompt);

  // info 提取技能白名单（排序保证签名稳定）
  const skills = extractSkills(options);

  // info 提取 MCP 定义事实（影响子进程 spawn）
  const mcpDefinitionFacts = extractMcpDefinitionFacts(options.mcpServers);

  // info 计算环境变量指纹（标识路由/凭据变化）
  const envFingerprint = computeEnvFingerprint(options.env);

  // info 计算凭证指纹（独立于 env 指纹，仅标识认证身份）
  const credentialsFingerprint = computeCredentialsFingerprint(options.env);

  return {
    cwd: options.cwd ?? process.cwd(),
    model: options.model ?? 'unknown',
    systemPromptPrefix,
    maxTurns: options.maxTurns,
    skills,
    mcpDefinitionFacts,
    envFingerprint,
    credentialsFingerprint,
  };
}

// info 从 SDK Options 提取技能白名单
// info 排序后返回，保证签名稳定
function extractSkills(options: Options): string[] {
  const skills = (options as Options & { skills?: string[] }).skills;
  if (!skills || skills.length === 0) {
    return [];
  }

  return [...skills].sort();
}

// info 从 SDK Options 的 mcpServers 提取 MCP 定义事实
// info 仅读取键和配置形状，不建立客户端连接
function extractMcpDefinitionFacts(
  mcpServers: Options['mcpServers'],
): unknown[] {
  if (!mcpServers) {
    return [];
  }

  const entries = Object.entries(mcpServers as Record<string, unknown>);
  if (entries.length === 0) {
    return [];
  }

  // info 按键排序，保证签名稳定
  return entries
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, config]) => ({
      mcpId: key,
      config: normalizeMcpConfig(config),
    }));
}

// info 归一化 MCP 服务器配置（提取影响子进程 spawn 的字段）
function normalizeMcpConfig(config: unknown): unknown {
  if (!config || typeof config !== 'object') {
    return null;
  }

  const cfg = config as Record<string, unknown>;

  return {
    type: cfg.type ?? null,
    command: cfg.command ?? null,
    args: cfg.args ?? null,
    url: cfg.url ?? null,
    headers: cfg.headers ?? null,
  };
}

// info 计算环境变量指纹
// info 对键排序后序列化并哈希，标识路由/凭据变化
function computeEnvFingerprint(env: Options['env']): string {
  if (!env) {
    return '';
  }

  // info 对键排序后生成稳定序列化
  const sortedEntries = Object.entries(env).sort(([a], [b]) =>
    a.localeCompare(b),
  );

  return createHash('sha256')
    .update(JSON.stringify(sortedEntries))
    .digest('hex');
}

// info 从环境变量中提取认证材料并计算凭证指纹
// info 仅提取 ANTHROPIC_API_KEY 和 ANTHROPIC_AUTH_TOKEN，独立于 env 指纹
// info 凭证变更（增删改 key）会导致指纹变化，触发连接重建
function computeCredentialsFingerprint(env: Options['env']): string {
  if (!env) {
    return '';
  }

  // info 提取认证相关环境变量
  const apiKey = env.ANTHROPIC_API_KEY ?? '';
  const authToken = env.ANTHROPIC_AUTH_TOKEN ?? '';

  // info 无认证材料时返回空字符串（external-cli 路由）
  if (!apiKey && !authToken) {
    return '';
  }

  return fingerprintCredentials([apiKey, authToken]);
}

// info 从配置事实重建连接签名（rebuild 维度）
// info 仅涵盖需要重建子进程才能生效的字段：
// info cwd/model/systemPrompt/maxTurns/skills/mcp 定义/env 指纹/凭证指纹
// info 不包含 permissionMode（属于 live 维度，可热更新）
export function rebuildSignature(facts: ConnectionConfigFacts): string {
  const payload = {
    cwd: facts.cwd,
    model: facts.model,
    systemPrompt: facts.systemPromptPrefix,
    maxTurns: facts.maxTurns ?? null,
    skills: facts.skills ?? [],
    mcpDefinitionFacts: facts.mcpDefinitionFacts ?? [],
    envFingerprint: facts.envFingerprint ?? '',
    credentialsFingerprint: facts.credentialsFingerprint ?? '',
  };

  return JSON.stringify(payload);
}

// info 从工具策略事实生成 live 签名（live 维度）
// info 涵盖可热更新的字段：permissionMode/disabledTools/mcps
// info 这些字段变化不需要重建连接，通过 SDK 热更新接口生效
export function liveSignature(toolPolicyFacts: ToolPolicyFacts): string {
  const payload = {
    permissionMode: toolPolicyFacts.permissionMode,
    disabledTools: toolPolicyFacts.disabledTools,
    mcps: toolPolicyFacts.mcps,
  };

  return JSON.stringify(payload);
}

// info 比较两个签名是否一致
// info 返回 true 表示签名未变化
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

// info 检测连接配置是否发生变化（双层签名比较）
// info 同时比较 rebuild 签名和 live 签名，返回结构化结果
// info - requiresRebuild: rebuild 签名变化，需要重建连接
// info - livePolicyChanged: live 签名变化，可通过热更新生效
export function hasConnectionConfigChanged(
  oldFacts: ConnectionConfigFacts | null,
  newFacts: ConnectionConfigFacts,
  oldPolicyFacts: ToolPolicyFacts | null,
  newPolicyFacts: ToolPolicyFacts,
): ConnectionConfigChangeResult {
  // info 首次连接，rebuild 和 live 都视为变化
  if (!oldFacts) {
    return {
      changed: true,
      requiresRebuild: true,
      livePolicyChanged: !oldPolicyFacts
        ? true
        : !toolPolicyFactsEqual(oldPolicyFacts, newPolicyFacts),
    };
  }

  // info 比较 rebuild 签名
  const oldRebuildSig = rebuildSignature(oldFacts);
  const newRebuildSig = rebuildSignature(newFacts);
  const requiresRebuild = !isSameSignature(oldRebuildSig, newRebuildSig);

  // info 比较 live 签名
  let livePolicyChanged = false;
  if (oldPolicyFacts) {
    const oldLiveSig = liveSignature(oldPolicyFacts);
    const newLiveSig = liveSignature(newPolicyFacts);
    livePolicyChanged = !isSameSignature(oldLiveSig, newLiveSig);
  } else {
    // info 首次记录策略事实，视为变化
    livePolicyChanged = true;
  }

  return {
    changed: requiresRebuild || livePolicyChanged,
    requiresRebuild,
    livePolicyChanged,
  };
}

// info 记录连接配置变更日志
// info 用于调试和审计，仅记录 rebuild 维度字段
export function logConnectionConfigChange(
  oldFacts: ConnectionConfigFacts | null,
  newFacts: ConnectionConfigFacts,
): void {
  if (!oldFacts) {
    logger.info('[agentSessionWarmup] 首次连接配置', {
      cwd: newFacts.cwd,
      model: newFacts.model,
    });
    return;
  }

  const changes: string[] = [];
  if (oldFacts.cwd !== newFacts.cwd) changes.push('cwd: ' + oldFacts.cwd + ' → ' + newFacts.cwd);
  if (oldFacts.model !== newFacts.model) changes.push('model: ' + oldFacts.model + ' → ' + newFacts.model);
  if (oldFacts.systemPromptPrefix !== newFacts.systemPromptPrefix) changes.push('systemPrompt: changed');
  if (oldFacts.maxTurns !== newFacts.maxTurns) changes.push('maxTurns: ' + oldFacts.maxTurns + ' → ' + newFacts.maxTurns);
  if ((oldFacts.skills ?? []).join(',') !== (newFacts.skills ?? []).join(',')) changes.push('skills: changed');
  if ((oldFacts.envFingerprint ?? '') !== (newFacts.envFingerprint ?? '')) changes.push('envFingerprint: changed');
  if ((oldFacts.credentialsFingerprint ?? '') !== (newFacts.credentialsFingerprint ?? '')) changes.push('credentialsFingerprint: changed');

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
  // info 连接锁定模型标识（turn-scoped pinning）
  // info 活动轮次锁定到创建时的模型，mid-window 编辑不影响进行中的轮次
  connectionModelId?: string;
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
  // info 会话恢复 token（SDK session_id）
  // info 用于从上一次会话继续，加载历史对话上下文
  // info undefined 表示全新会话，不恢复历史
  resume?: string;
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
// info - 凭证指纹计算（标识认证身份，key rotation 不影响）
// info - 连接模型锁定（turn-scoped pinning，mid-window 编辑不影响进行中轮次）
export async function buildClaudeCodeQueryRequestForAgentSession(
  params: QueryRequestParams,
): Promise<{ sdkOptions: Options; routeFacts: RouteFacts; credentialsFingerprint: string }> {
  const {
    cwd,
    permissionMode,
    systemPrompt,
    mcpConfigs,
    extraEnv,
    model,
    connectionModelId,
    channelMode,
    skills,
    toolPolicyRules,
    declaredContextWindow,
    resume,
  } = params;

  // info H6: 连接模型锁定 - 活动轮次使用创建时捕获的模型
  // info connectionModelId 存在且与 model 不同时，表示 turn-scoped 锁定
  const effectiveModel = connectionModelId ?? model;
  const pinSubModelsToPrimary = connectionModelId !== undefined && connectionModelId !== model;

  logger.info('[agentSessionWarmup] 构建 Agent Session 查询请求', {
    sessionId: params.sessionId,
    agentId: params.agentId,
    cwd,
    model: effectiveModel,
    pinSubModelsToPrimary,
    hasResume: !!resume,
  });

  // info 1. 解析运行时路由（使用锁定模型）
  // 使用 as 类型断言，因为 model 是可选扩展字段
  const routeFacts = await resolveClaudeCodeRuntimeRoute({
    model: effectiveModel,
  } as Parameters<typeof resolveClaudeCodeRuntimeRoute>[0]);

  // info 2. 构建会话设置（动态导入，避免 Jest 测试环境兼容性问题）
  // info 传入 sessionId 用于 steerHook 注册与 API Key 轮转亲和
  // info 注入 onMcpReconcile 回调：MCP 工具缓存预热完成后刷新 toolPolicySnapshot
  // info 确保后续 turn 的工具权限解析与缓存预热后实际暴露的工具保持一致
  const { buildClaudeCodeSessionSettings } = await import('./settingsBuilder');
  const settings = await buildClaudeCodeSessionSettings({
    cwd,
    agentId: params.agentId,
    routeFacts,
    mcpConfigs,
    permissionMode,
    systemPrompt,
    model: effectiveModel,
    extraEnv,
    declaredContextWindow,
    channelMode,
    skills,
    toolPolicyRules,
    sessionId: params.sessionId,
    onMcpReconcile: () =>
      refreshToolPolicySnapshot(params.sessionId, permissionMode, toolPolicyRules),
  });

  // info 3. 将设置转换为 SDK Options 格式
  // info resume 仅在非空时设置，undefined 表示全新会话
  const sdkOptions: Options = {
    cwd: settings.cwd,
    env: settings.env,
    mcpServers: settings.mcpServers as unknown as Record<string, import('@anthropic-ai/claude-agent-sdk').McpServerConfig> | undefined,
    canUseTool: settings.canUseTool,
    hooks: settings.hooks,
    permissionMode: settings.permissionMode as Options['permissionMode'],
    systemPrompt: settings.systemPrompt,
    model: settings.model,
    // info 透传默认白名单（内置 MCP 工具免审批列表，来自 buildClaudeCodeSessionSettings）
    ...(settings.allowedTools && settings.allowedTools.length > 0
      ? { allowedTools: settings.allowedTools }
      : {}),
    ...(settings.disallowedTools && settings.disallowedTools.length > 0
      ? { disallowedTools: settings.disallowedTools }
      : {}),
    // info 技能白名单（skill 名列表，合并 managed + workspace 发现）
    ...(settings.skills && settings.skills.length > 0
      ? { skills: settings.skills }
      : {}),
    ...(resume ? { resume } : {}),
  };

  // info H1: 计算凭证指纹（标识认证身份，独立于 key rotation）
  // info external-cli 路由无密钥，使用固定标识
  // info gateway/direct 路由基于当前 apiKey 计算指纹
  const credentialsFingerprint = routeFacts.routing === 'external-cli'
    ? 'external-cli'
    : fingerprintCredentials([routeFacts.apiKey ?? '']);

  logger.info('[agentSessionWarmup] 查询请求构建完成', {
    sessionId: params.sessionId,
    routing: routeFacts.routing,
    hasCredentialsFingerprint: !!credentialsFingerprint,
    pinSubModelsToPrimary,
  });

  return { sdkOptions, routeFacts, credentialsFingerprint };
}

// info 为 Agent Session 构建预热查询请求
// info 在预热时使用，省略非必要的配置项，降低预热开销
export async function buildClaudeCodeWarmQueryRequestForAgentSession(
  params: QueryRequestParams,
): Promise<{ sdkOptions: Options; routeFacts: RouteFacts; credentialsFingerprint: string }> {
  // info 1. 调用 buildClaudeCodeQueryRequestForAgentSession 构建完整请求
  const { sdkOptions, routeFacts, credentialsFingerprint } = await buildClaudeCodeQueryRequestForAgentSession(params);

  // info 2. 使用 stripWarmQueryOptions 精简 options
  // info 移除 canUseTool、hooks、abortController 等非必要字段
  const { stripWarmQueryOptions } = await import('./ClaudeCodeWarmQueryManager');
  const warmOptions = stripWarmQueryOptions(sdkOptions);

  logger.info('[agentSessionWarmup] 预热查询请求构建完成', {
    sessionId: params.sessionId,
    routing: routeFacts.routing,
  });

  return { sdkOptions: warmOptions, routeFacts, credentialsFingerprint };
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

// info ============ MCP 工具发现后回写 toolPolicySnapshot ============

// info 刷新会话级工具策略快照（MCP 工具缓存预热完成后调用）
// info 动态导入 toolPolicySnapshotManager，避免 Jest 测试环境 ESM 兼容性问题
// info 断裂点 3.1 修复：MCP 工具发现后显式回写 snapshot，保持权限解析与缓存一致
async function refreshToolPolicySnapshot(
  sessionId: string,
  permissionMode: string,
  rules?: ToolPolicyRule[],
): Promise<void> {
  try {
    const { toolPolicySnapshotManager } = await import('./agentTools');
    toolPolicySnapshotManager.ensureSnapshot(sessionId, {
      permissionMode,
      rules,
    });
    logger.info('[agentSessionWarmup] MCP 工具发现后已刷新 toolPolicySnapshot', {
      sessionId,
    });
  } catch (error) {
    logger.warn('[agentSessionWarmup] 刷新 toolPolicySnapshot 失败', {
      sessionId,
      error,
    });
  }
}