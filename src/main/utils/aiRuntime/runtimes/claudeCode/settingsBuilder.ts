// info Claude Agent SDK 会话设置构建器
// info 负责将 Agent 配置转换为 SDK session settings 对象

import { type Options } from '@anthropic-ai/claude-agent-sdk';
import { createRequire } from 'module';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { realpathSync, existsSync, statSync, readdirSync } from 'fs';
import path from 'path';
import { aiLogger } from '../../../logger';
import { createSdkMcpServerInstance } from '../../mcp-bridge/createSdkMcpServerInstance';
import {
  buildPreToolUseHooks,
  buildToolPolicy,
  createCanUseToolCallback,
} from './agentTools';
import { toolApprovalRegistry } from './ToolApprovalRegistry';
import { with1mSuffix } from './contextWindowSuffix';
import { askUserPreToolHook } from './askUserPreToolHook';
import { normalizeClaudePermissionMode } from './normalizeClaudePermissionMode';
import { resolveDisallowedTools } from './toolConditions';
import type { ClaudeToolDescriptorDef } from './toolRegistry';
import type { PreToolUseHook } from './types';
import {
  buildDynamicSystemPrompt,
  resolveLanguageInstruction,
} from './promptBuilder';
import type { McpServerConfig } from '../../mcp/types';
import { createApiKeyRotator, type ApiKeyRotator } from './apiKeyRotation';
import { resolveAnthropicCacheSettings } from '../../../../../shared/ai/anthropicCache';
import {
  AUTONOMY_TOOLS_MCP_SERVER,
  AUTONOMY_TOOLS_AUTO_APPROVED,
  YUNA_BUILTIN_MCP_SERVER,
  CLI_TOOLS_MCP_SERVER,
  CLI_TOOLS_AUTO_APPROVED,
  toBuiltinRuntimeName,
} from './builtinApproval';
import { ensureGatewayApiKey } from '../../gateway/apiKeyStore';

const logger = aiLogger;

// info Anthropic 原生协议提供者标识（支持 Anthropic Messages API 直连）
const ANTHROPIC_NATIVE_PROTOCOLS = ['anthropic'];

// info 平台二进制扩展名映射（已内联到 resolveClaudeExecutablePath）

// info 将 asar 包内路径转换为 asar.unpacked 磁盘路径
// info 开发模式直接返回原路径，打包后当路径在 app.asar 内时替换为 app.asar.unpacked
function toAsarUnpackedPath(filePath: string): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { app: electronApp } = require('electron');
    if (!electronApp || !electronApp.isPackaged) return filePath;
    const appPath = electronApp.getAppPath();
    if (!appPath.endsWith('.asar')) return filePath;
    const unpackedAppPath = appPath.replace(/\.asar$/, '.asar.unpacked');
    if (filePath === appPath) return unpackedAppPath;
    const sep = path.sep;
    const appPathPrefix = `${appPath}${sep}`;
    if (!filePath.startsWith(appPathPrefix)) return filePath;
    return path.join(unpackedAppPath, path.relative(appPath, filePath));
  } catch {
    return filePath;
  }
}

// info 根据进程平台 + 架构解析 Claude Code 可执行文件路径
// info 使用 SDK 主包的 createRequire 定位平台特定二进制包
// info asar 打包后路径自动转换为 app.asar.unpacked 磁盘路径
// info Linux 优先尝试 musl 变体（适配 Alpine 等轻量发行版）
export function resolveClaudeExecutablePath(): string {
  // info 从 SDK 主包创建 require 解析器，确保路径解析正确
  const sdkRequire = createRequire(
    require.resolve('@anthropic-ai/claude-agent-sdk'),
  );
  const extension = process.platform === 'win32' ? '.exe' : '';

  // info 构建候选包名列表
  const nativePackages =
    process.platform === 'linux'
      ? [
          `@anthropic-ai/claude-agent-sdk-linux-${process.arch}-musl`,
          `@anthropic-ai/claude-agent-sdk-linux-${process.arch}`,
        ]
      : [`@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`];

  for (const packageName of nativePackages) {
    try {
      // info 使用 SDK 的 require.resolve 解析平台二进制路径
      const binaryPath = sdkRequire.resolve(
        `${packageName}/claude${extension}`,
      );
      const asarPath = toAsarUnpackedPath(binaryPath);
      logger.info(
        `[ClaudeCodeSettings] 解析到平台二进制: ${packageName} → ${asarPath}`,
      );
      return asarPath;
    } catch {
      // info 可选原生包因平台而异，继续尝试下一个候选包
    }
  }

  throw new Error(
    `Claude Code 原生二进制未找到 (${process.platform}-${process.arch})。请重新安装 @anthropic-ai/claude-agent-sdk 及其可选依赖。`,
  );
}

// info 判断模型提供者是否支持 Anthropic 原生 Messages API 协议
// info 仅 anthropic 协议提供者可以直连，其他需要经过网关转换
function supportsAnthropicMessages(protocol?: string): boolean {
  if (!protocol) {
    return false;
  }
  return ANTHROPIC_NATIVE_PROTOCOLS.includes(protocol.toLowerCase());
}

// info 路由决策参数
export interface RouteDecisionParams {
  // info 提供者协议类型（anthropic / openai / gemini / openai-compatible 等）
  protocol?: string;
  // info 提供者是否已配置（有 API Key）
  hasCredentials?: boolean;
  // info 用户是否已登录外部 Claude Code CLI
  isExternalCli?: boolean;
  // info 手动覆盖的 baseUrl
  overrideBaseUrl?: string;
  // info 手动覆盖的 API Key
  overrideApiKey?: string;
  // info 手动覆盖的模型标识
  overrideModel?: string;
  // info 多 API Key 列表（启用 round-robin 轮转和会话亲和）
  apiKeys?: string[];
}

// info 全局 API Key 轮转器注册表
// info 按 key 集合指纹索引，相同 key 集合复用同一个轮转器实例
const apiKeyRotatorRegistry = new Map<string, ApiKeyRotator>();

// info 获取或创建指定 key 集合的轮转器
// info 单 key 或空 key 集合返回 undefined（无需轮转）
export function resolveApiKeyRotator(
  apiKeys: string[],
): ApiKeyRotator | undefined {
  // info 过滤空值和空白 key
  const validKeys = apiKeys.filter(
    (k) => typeof k === 'string' && k.trim().length > 0,
  );
  if (validKeys.length <= 1) {
    return undefined;
  }

  // info 使用换行分隔 join 作为指纹（key 顺序敏感）
  const fingerprint = validKeys.join('\n');
  let rotator = apiKeyRotatorRegistry.get(fingerprint);
  if (!rotator) {
    rotator = createApiKeyRotator(validKeys);
    apiKeyRotatorRegistry.set(fingerprint, rotator);
    logger.info('[ClaudeCodeSettings] 创建 API Key 轮转器', {
      keyCount: validKeys.length,
    });
  }
  return rotator;
}

// info 重置 API Key 轮转器注册表（仅用于测试隔离）
export function resetApiKeyRotatorRegistry(): void {
  apiKeyRotatorRegistry.clear();
}

// info 解析轮转后的 API Key
// info 当 apiKeys 包含多个有效 key 时，通过轮转器选择一个
function resolveRotatedApiKey(
  apiKeys: string[] | undefined,
  sessionId: string | undefined,
): string | undefined {
  if (!apiKeys || apiKeys.length === 0) {
    return undefined;
  }
  const rotator = resolveApiKeyRotator(apiKeys);
  if (!rotator) {
    return undefined;
  }
  const key = rotator.getNextKey(sessionId);
  return key || undefined;
}

// info 根据模型提供者协议决定 direct/gateway/external-cli 路由
// info direct: 提供者支持 Anthropic Messages 协议，SDK 直连
// info gateway: 提供者使用其他协议，通过 ApiGateway 转换
// info external-cli: 用户已登录 Claude Code CLI，使用 OAuth 凭据
export function deriveRouteFacts(
  override?: RouteDecisionParams & {
    baseUrl?: string;
    apiKey?: string;
    model?: string;
    sessionId?: string;
  },
): RouteFacts {
  const {
    protocol,
    hasCredentials,
    isExternalCli,
    overrideBaseUrl,
    overrideApiKey,
    overrideModel,
    baseUrl,
    apiKey,
    apiKeys,
    sessionId,
    model,
  } = override ?? {};

  // info 解析轮转后的 API Key（多 key 时启用 round-robin + 会话亲和）
  const rotatedApiKey = resolveRotatedApiKey(apiKeys, sessionId);

  // info 分支 1: external-cli — 用户已登录外部 CLI，使用 OAuth 凭据
  if (isExternalCli) {
    logger.info(
      '[ClaudeCodeSettings] 路由决策: external-cli（使用外部 CLI 凭据）',
    );
    return {
      routing: 'external-cli',
      model: model ?? overrideModel,
    };
  }

  // info 分支 2: gateway — 提供者不支持 Anthropic 原生协议
  if (protocol && !supportsAnthropicMessages(protocol)) {
    // info 网关地址优先使用手动覆盖
    const gatewayBaseUrl = overrideBaseUrl ?? baseUrl;
    // info 优先级：手动覆盖 > 轮转 key > 单 key
    const gatewayApiKey = overrideApiKey ?? rotatedApiKey ?? apiKey;

    logger.info('[ClaudeCodeSettings] 路由决策: gateway', {
      protocol,
      baseUrl: gatewayBaseUrl,
      hasOverride: !!overrideBaseUrl,
    });

    return {
      routing: 'gateway',
      baseUrl: gatewayBaseUrl,
      apiKey: gatewayApiKey,
      model: model ?? overrideModel,
    };
  }

  // info 分支 3: direct — 支持 Anthropic 原生协议或未提供协议信息
  logger.info('[ClaudeCodeSettings] 路由决策: direct', {
    protocol: protocol ?? 'unknown',
    hasCredentials,
  });

  return {
    routing: 'direct',
    baseUrl: baseUrl ?? overrideBaseUrl,
    // info 优先级：轮转 key > 单 key > 手动覆盖（保持 direct 分支 key 优先语义）
    apiKey: rotatedApiKey ?? apiKey ?? overrideApiKey,
    model: model ?? overrideModel,
  };
}

// info 全局 ApiGatewayService 单例实例
let apiGatewayServiceInstance:
  import('../../gateway/ApiGatewayService').ApiGatewayService | null = null;

// info 确保网关运行时已启动
// info 当路由决策为 gateway 时，调用此函数启动本地 ApiGateway HTTP 服务
// info 返回网关的 baseUrl 和 apiKey，注入到 SDK 环境变量
export async function resolveApiGatewayRuntime(): Promise<{
  baseUrl: string;
  apiKey: string;
} | null> {
  // info 懒加载 ApiGatewayService，避免循环依赖
  if (!apiGatewayServiceInstance) {
    const { ApiGatewayService } =
      await import('../../gateway/ApiGatewayService');
    apiGatewayServiceInstance = new ApiGatewayService();
  }

  // info 确保网关已启动
  if (!apiGatewayServiceInstance.isRunning()) {
    logger.info('[ClaudeCodeSettings] 启动 ApiGateway 服务');
    await apiGatewayServiceInstance.start();
  }

  const host = apiGatewayServiceInstance.getHost();
  const port = apiGatewayServiceInstance.getPort();

  // info 网关 API Key：优先复用 GATEWAY_API_KEY，否则读取持久化 key（首次自动生成），
  // info 与网关中间件 auth.ts 同源校验，避免未配置时网关模式全部 401
  const apiKey = ensureGatewayApiKey();

  logger.info('[ClaudeCodeSettings] ApiGateway 已就绪', { host, port });

  return {
    baseUrl: `http://${host}:${port}`,
    apiKey,
  };
}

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
  // info Agent ID（可选，用于 agent-memory MCP Server 注入）
  agentId?: string;
  // info 模型路由信息
  routeFacts: RouteFacts;
  // info MCP 配置列表（用于构建 SDK 内联 MCP 服务器）
  mcpConfigs?: McpServerConfig[];
  // info 权限模式
  permissionMode?: string;
  // info 是否启用内置 assistant MCP 服务器（决定默认白名单是否包含 mcp__assistant__*）
  // info 未显式传入时，从 mcpConfigs 中检测名为 assistant 的活跃内置服务器
  assistantMcpEnabled?: boolean;
  // info 系统提示词（Plan 模式指令）
  systemPrompt?: string;
  // info 允许的工具列表
  allowedTools?: string[];
  // info 禁用的工具列表
  disallowedTools?: string[];
  // info 模型标识（覆盖路由中的模型）
  model?: string;
  // info P2-4: 计划模型(映射到 ANTHROPIC_DEFAULT_SONNET_MODEL),缺省回退到主模型
  planModel?: string;
  // info P2-4: 小模型(映射到 ANTHROPIC_DEFAULT_HAIKU_MODEL),缺省回退到主模型
  smallModel?: string;
  // info 额外环境变量
  extraEnv?: Record<string, string | undefined>;
  // info Gateway 路由专用：真实 providerKey，通过 ANTHROPIC_CUSTOM_HEADERS 传递给 Gateway
  providerKey?: string;
  // info 模型声明的上下文窗口大小（用于 [1m] 后缀判断）
  declaredContextWindow?: number;
  // info 是否启用外部渠道安全策略
  channelMode?: boolean;
  // info 技能白名单（限制 Agent 可用的技能）
  skills?: string[];
  // info 工具策略规则（覆盖默认策略）
  toolPolicyRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[];
  // info 会话 ID（用于 API Key 轮转的会话亲和）
  sessionId?: string;
  // info MCP 缓存预热完成后的链式更新回调（用于刷新 toolPolicySnapshot 与 mcpToolMetadata）
  // info 仅在初始预热超时分支触发一次，调用方可在此重建策略快照并合并元数据
  onMcpReconcile?: () => Promise<void> | void;
  // info 提供者是否为外部 CLI（决定是否注入私有 skill 插件目录）
  providerIsExternalCli?: boolean;
  // info 内置角色标识（决定是否注入私有 skill 插件目录与角色定义加载）
  builtinRole?: string;
  // info 私有 skill 插件目录路径（needsPrivateSkillPlugin 为 true 时注入到 plugins）
  skillPluginDirectory?: string;
}

// info 构建系统提示词（委托分层构建器，保留旧参数签名以向后兼容）
export function buildSystemPrompt(options?: {
  planModeInstructions?: string;
  // info 是否启用外部渠道安全策略（当消息来自外部渠道时设为 true）
  channelMode?: boolean;
  // info UI 语言设置（用于语言指令注入）
  uiLanguage?: string;
}): string {
  const { planModeInstructions, channelMode, uiLanguage } = options ?? {};

  // info 将 planModeInstructions 作为角色层自定义指令传入
  // info 无自定义指令时由构建器回退到内置默认模板
  return buildDynamicSystemPrompt({
    agentInstructions: planModeInstructions,
    channelMode,
    uiLanguage,
  });
}

// info 获取语言指令（委托给 promptBuilder 的统一实现，保留旧导出名以向后兼容）
// info 指导 Agent 使用用户的语言进行响应
// info 支持中英文场景，其他语言默认使用英语
export function getLanguageInstruction(uiLanguage: string): string | undefined {
  return resolveLanguageInstruction(uiLanguage);
}

// info 构建运行时指导上下文
// info 注入 Node.js/bun/uv 等运行时路径信息
// info 帮助 Agent 使用正确的运行时环境执行命令
export function buildRuntimeContext(): string | undefined {
  const parts: string[] = [];

  // info 检测 Node.js 路径
  try {
    const nodePath = process.execPath;
    if (nodePath) {
      parts.push(`Node.js 可执行路径: ${nodePath}`);
    }
  } catch {
    // info 忽略获取失败
  }

  // info 检测平台信息
  parts.push(`平台: ${process.platform} (${process.arch})`);

  if (parts.length === 0) {
    return undefined;
  }

  return `## 运行时环境

${parts.join('\n')}

使用系统 PATH 中的标准运行时执行命令。如果遇到 "command not found" 错误，请使用绝对路径重试。`;
}

// info 清洗 MCP 服务器名：仅保留字母数字、下划线、连字符，其余替换为连字符
// info 防止含特殊字符的名称生成非法的 mcp__{server}__{tool} 工具名
function sanitizeMcpServerName(name: string): string {
  const sanitized = name
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
  return sanitized.length > 0 ? sanitized : `mcp-${Date.now()}`;
}

// info 构建 MCP 服务器配置映射
// info 遍历 Agent 的 MCP 配置列表，为每个配置创建 SDK 内联 MCP 服务器
// info 传输类型修正：stdio 显式声明 type；streamableHttp 使用 http 类型而非 sse
// info 重名处理：清洗后的名称重复时追加序号后缀，避免静默覆盖
export async function buildMcpServers(
  mcpConfigs?: McpServerConfig[],
): Promise<Record<string, unknown> | undefined> {
  if (!mcpConfigs || mcpConfigs.length === 0) {
    return undefined;
  }

  const servers: Record<string, unknown> = {};

  for (const config of mcpConfigs) {
    if (!config.isActive) {
      logger.info(
        `[ClaudeCodeSettings] 跳过未激活的 MCP 服务器: ${config.name}`,
      );
      continue;
    }

    try {
      // info 清洗服务器名并处理重名（追加序号后缀）
      let serverKey = sanitizeMcpServerName(config.name);
      if (serverKey in servers) {
        const baseKey = serverKey;
        let suffix = 2;
        while (serverKey in servers) {
          serverKey = `${baseKey}-${suffix}`;
          suffix += 1;
        }
        logger.warn(
          `[ClaudeCodeSettings] MCP 服务器名称冲突，已重命名: ${config.name} → ${serverKey}`,
        );
      }

      if (config.transport === 'inMemory' || config.builtinId) {
        // info 内存传输：创建 SDK 内联 MCP 桥接服务器
        const mcpId = config.id;
        const mcpServer: McpServer = await createSdkMcpServerInstance(mcpId);
        servers[serverKey] = {
          type: 'sdk',
          name: config.name,
          instance: mcpServer,
        };
      } else if (config.transport === 'stdio' && config.command) {
        // info stdio 传输：显式声明 type 字段，直接传递命令和参数
        servers[serverKey] = {
          type: 'stdio',
          command: config.command,
          args: config.args,
          env: config.env,
          ...(config.timeout ? { timeout: config.timeout } : {}),
        };
      } else if (config.baseUrl) {
        // info SSE/streamableHttp 传输：按配置的实际传输类型声明，默认 sse
        const urlType = config.transport === 'streamableHttp' ? 'http' : 'sse';
        servers[serverKey] = {
          type: urlType,
          url: config.baseUrl,
          ...(config.headers ? { headers: config.headers } : {}),
        };
      } else {
        // info 无可用传输信息时记录并跳过，不再静默 continue
        logger.warn(
          `[ClaudeCodeSettings] MCP 服务器缺少传输配置，已跳过: ${config.name}（transport=${config.transport}）`,
        );
        continue;
      }

      logger.info(`[ClaudeCodeSettings] 已添加 MCP 服务器: ${config.name}`);
    } catch (error) {
      logger.error(
        `[ClaudeCodeSettings] 创建 MCP 服务器失败: ${config.name}`,
        error,
      );
    }
  }

  return Object.keys(servers).length > 0 ? servers : undefined;
}

// info 工具权限构建可选参数
interface ToolPermissionOptions {
  // info 会话 ID
  sessionId?: string;
  // info 会话工作目录（运行时工具条件判定依据）
  cwd?: string;
  // info 调用方显式禁用的工具
  disabledTools?: string[];
  // info 工具描述符覆盖（测试或自定义注册表注入）
  toolDefs?: ClaudeToolDescriptorDef[];
}

// info 计算运行时禁用工具集合（条件推导 + 调用方显式禁用）
function resolveRuntimeDisallowedTools(
  options?: ToolPermissionOptions,
): string[] {
  const cwd = options?.cwd ?? process.cwd();
  // info 运行时上下文：工作目录与是否为 git 仓库（供工具启用谓词消费）
  const runtimeDisabled = resolveDisallowedTools(
    {
      cwd,
      hasGitRepository: existsSync(path.join(cwd, '.git')),
    },
    options?.toolDefs,
  );
  const explicitDisabled = options?.disabledTools ?? [];
  return [...new Set([...runtimeDisabled, ...explicitDisabled])];
}

// info 构建工具权限控制
// info 返回 canUseTool 回调、PreToolUse hooks 和 disallowedTools
// info options.sessionId 传递给 buildPreToolUseHooks，启用 steerHook 注册
export function buildToolPermissions(
  permissionMode: string,
  agentRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
  options?: ToolPermissionOptions,
): Pick<Options, 'canUseTool' | 'hooks'> & { disallowedTools?: string[] } {
  // info 构建 ToolPolicySnapshot（含 agent 自定义规则）
  const policy = buildToolPolicy(permissionMode, agentRules);
  // info 合并运行时条件与显式禁用，作为 SDK 禁用列表与 hook 判定依据
  const disallowedTools = resolveRuntimeDisallowedTools(options);

  // info 创建 canUseTool 回调，传入 sessionId 通过闭包绑定到审批注册条目
  const canUseTool = createCanUseToolCallback(
    policy as unknown as Parameters<typeof createCanUseToolCallback>[0],
    toolApprovalRegistry,
    { sessionId: options?.sessionId },
  );

  // info 构建 PreToolUse hooks 链（安全拦截层）
  // info 传入 sessionId 以启用 steerHook，支持运行中重定向消息注入
  const hooks = buildPreToolUseHooks(permissionMode, {
    sessionId: options?.sessionId,
    cwd: options?.cwd,
    disabledTools: disallowedTools,
  });

  return {
    canUseTool: canUseTool as unknown as Options['canUseTool'],
    hooks: hooks as unknown as Options['hooks'],
    ...(disallowedTools.length > 0 ? { disallowedTools } : {}),
  };
}

// info headless 模式下需要拦截的交互式工具集合
// info 这些工具会阻塞等待用户响应，headless 模式下必须拒绝执行
const HEADLESS_INTERACTIVE_TOOLS = new Set<string>([
  'AskUserQuestion',
  'EnterPlanMode',
  'ExitPlanMode',
  'EnterWorktree',
]);

// info headless 模式交互式工具拦截 hook
// info 在 headless 模式下禁止交互式工具（如 AskUserQuestion、Plan 模式切换、worktree 切换）
export function headlessInteractiveToolHook(payload: {
  toolName: string;
  toolInput: Record<string, unknown>;
}):
  | {
      continue?: boolean;
      hookSpecificOutput?: {
        hookEventName: string;
        permissionDecision?: 'deny';
        permissionDecisionReason?: string;
      };
    }
  | undefined {
  if (HEADLESS_INTERACTIVE_TOOLS.has(payload.toolName)) {
    return {
      continue: false,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny' as const,
        permissionDecisionReason: 'headless 模式下禁止交互式工具',
      },
    };
  }
  return undefined;
}

// info headless 模式配置变更拦截 hook
// info 在 headless 模式下禁止配置变更工具（如 config）
function headlessConfigMutationHook(payload: {
  toolName: string;
  toolInput: Record<string, unknown>;
}):
  | {
      continue?: boolean;
      hookSpecificOutput?: {
        hookEventName: string;
        permissionDecision?: 'deny';
        permissionDecisionReason?: string;
      };
    }
  | undefined {
  if (payload.toolName === 'config' || payload.toolName === 'ConfigTool') {
    return {
      continue: false,
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny' as const,
        permissionDecisionReason: 'headless 模式下禁止配置变更工具',
      },
    };
  }
  return undefined;
}

// info 构建工具权限（含 headless 模式 hooks）
// info 在 headless 模式下追加交互式工具和配置变更拦截
// info options.sessionId 传递给 buildPreToolUseHooks，启用 steerHook 注册
export function buildToolPermissionsWithHeadless(
  permissionMode: string,
  headless: boolean,
  toolPolicyRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
  options?: ToolPermissionOptions,
): Pick<Options, 'canUseTool' | 'hooks'> & { disallowedTools?: string[] } {
  // info 合并运行时条件与显式禁用，作为 SDK 禁用列表与 hook 判定依据
  const disallowedTools = resolveRuntimeDisallowedTools(options);
  // info 获取 PreToolUse hooks 对象，传入 sessionId 以启用 steerHook
  const { PreToolUse: hooks } = buildPreToolUseHooks(permissionMode, {
    sessionId: options?.sessionId,
    cwd: options?.cwd,
    disabledTools: disallowedTools,
  });

  // info headless 模式下追加拦截 hooks（在尾部追加，确保最后执行）
  if (headless) {
    hooks.push(headlessInteractiveToolHook);
    hooks.push(headlessConfigMutationHook);
  }

  const policy = buildToolPolicy(permissionMode, toolPolicyRules);
  // info 传入 sessionId 通过闭包绑定到审批注册条目
  const canUseTool = createCanUseToolCallback(
    policy as unknown as Parameters<typeof createCanUseToolCallback>[0],
    toolApprovalRegistry,
    { sessionId: options?.sessionId },
  );

  // info 合并策略禁用与运行时条件，去重后交给 SDK 执行
  const mergedDisallowed = [
    ...new Set([...(policy.disabledTools ?? []), ...disallowedTools]),
  ];

  return {
    canUseTool: canUseTool as unknown as Options['canUseTool'],
    hooks: { PreToolUse: hooks } as unknown as Options['hooks'],
    disallowedTools: mergedDisallowed,
  };
}

// info 受限环境变量黑名单
// info 这些键由会话运行时统一管理，禁止外部注入覆盖
// info CLAUDE_CODE_USE_BEDROCK / CLAUDE_CODE_USE_VERTEX 强制为 '0'，禁用云厂商后端路由
const BLOCKED_ENV_KEYS: ReadonlySet<string> = new Set<string>([
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
]);

// info Gateway 自定义 header 常量：SDK 通过 ANTHROPIC_CUSTOM_HEADERS 携带到 Gateway
// info Gateway 从此 header 读取真实 providerKey，用于解析 provider 配置
export const GATEWAY_PROVIDER_KEY_HEADER = 'x-yuna-provider-key';

// info 受限环境变量的安全默认值
// info 强制禁用 Bedrock / Vertex 后端，统一走 Anthropic API 或网关路由
const BLOCKED_ENV_DEFAULTS: Record<string, string> = {
  CLAUDE_CODE_USE_BEDROCK: '0',
  CLAUDE_CODE_USE_VERTEX: '0',
};

// info 用户自定义环境变量禁止覆盖的黑名单
// info 这些键由会话运行时统一管理或涉及凭据安全，禁止从 userEnvVars 注入
// info 包含三类：
// info 1. 会话凭据类（API Key/Token/Auth）— 防止用户覆盖路由决策的认证信息
// info 2. 会话控制类（base URL/model/headers）— 防止用户绕过网关或注入恶意端点
// info 3. Prototype 污染防护（__proto__/constructor/prototype）— 防止对象原型链污染
const USER_ENV_BLOCKED_KEYS: ReadonlySet<string> = new Set<string>([
  // info 会话凭据类
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_ACCESS_KEY_ID',
  'AWS_SESSION_TOKEN',
  'AZURE_OPENAI_API_KEY',
  'OPENAI_API_KEY',
  'GOOGLE_API_KEY',
  'GEMINI_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'COHERE_API_KEY',
  'TOGETHER_API_KEY',
  'DEEPSEEK_API_KEY',
  'PERPLEXITY_API_KEY',
  'FIREWORKS_API_KEY',
  'REPLICATE_API_TOKEN',
  'HUGGINGFACE_API_KEY',
  'GITHUB_TOKEN',
  'NPM_TOKEN',
  'SSH_AUTH_SOCK',
  // info 会话控制类
  'ANTHROPIC_BASE_URL',
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_CUSTOM_HEADERS',
  'CLAUDE_CONFIG_DIR',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_GIT_BASH_PATH',
  'CLAUDE_CODE_API_KEY_HELPER_TTL_MS',
  'ELECTRON_RUN_AS_NODE',
  'ELECTRON_NO_ATTACH_CONSOLE',
  'ENABLE_TOOL_SEARCH',
  'NODE_OPTIONS',
  // info Prototype 污染防护（大小写不敏感匹配）
  '__PROTO__',
  'CONSTRUCTOR',
  'PROTOTYPE',
]);

// info 子进程必须清除的凭据类环境变量子集
// info 这些 key 即使被运行时设置也不应透传给 Claude Code 子进程，避免凭据泄露
// info 是 USER_ENV_BLOCKED_KEYS 的子集，仅保留纯凭据类（不含会话控制类如 ANTHROPIC_MODEL）
const CHILD_PROCESS_CREDENTIAL_KEYS: ReadonlySet<string> = new Set<string>([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_ACCESS_KEY_ID',
  'AWS_SESSION_TOKEN',
  'AZURE_OPENAI_API_KEY',
  'OPENAI_API_KEY',
  'GOOGLE_API_KEY',
  'GEMINI_API_KEY',
  'GROQ_API_KEY',
  'MISTRAL_API_KEY',
  'COHERE_API_KEY',
  'TOGETHER_API_KEY',
  'DEEPSEEK_API_KEY',
  'PERPLEXITY_API_KEY',
  'FIREWORKS_API_KEY',
  'REPLICATE_API_TOKEN',
  'HUGGINGFACE_API_KEY',
  'GITHUB_TOKEN',
  'NPM_TOKEN',
  'SSH_AUTH_SOCK',
  // info 自定义请求头可能携带 Authorization/x-api-key，必须清除
  'ANTHROPIC_CUSTOM_HEADERS',
]);

// info 外部渠道安全策略与制品报告提示词已统一收敛到 promptBuilder.ts
// info buildSystemPrompt 通过 buildDynamicSystemPrompt 间接使用，无需在此重复定义

// info 扫描 workspace 下 .claude/skills 目录，发现项目级 skill 名称
// info 以子目录名作为 skill 标识（与 SDK 的目录名匹配语义一致）
// info 仅识别直接子目录，不递归；目录存在即视为有效 skill
// info 读取异常或目录不存在时返回空数组，不抛出错误
export function discoverWorkspaceSkills(cwd: string): string[] {
  // info 未提供工作目录时直接返回空列表
  if (!cwd || cwd.trim().length === 0) {
    return [];
  }

  // info 拼接 .claude/skills 目录路径
  const skillsDir = path.join(cwd, '.claude', 'skills');

  // info 目录不存在时视为无 workspace skill
  if (!existsSync(skillsDir)) {
    return [];
  }

  let statResult: { isDirectory: boolean } | null = null;
  try {
    const stats = statSync(skillsDir);
    statResult = { isDirectory: stats.isDirectory() };
  } catch {
    // info 无法 stat（权限问题等），返回空列表
    return [];
  }

  // info 目标不是目录时视为无 workspace skill
  if (!statResult.isDirectory) {
    return [];
  }

  let entries: import('fs').Dirent[];
  try {
    // info 仅读取直接子项，不递归
    entries = readdirSync(skillsDir, { withFileTypes: true });
  } catch (error) {
    // info 读取失败时记录日志并返回空列表
    logger.warn('[ClaudeCodeSettings] 发现 workspace 技能失败', {
      skillsDir,
      error: error instanceof Error ? error.message : String(error),
    });
    return [];
  }

  // info 收集所有子目录名作为 skill 标识
  const names: string[] = [];
  for (const entry of entries) {
    // info 仅识别目录，跳过文件和符号链接逃逸风险
    if (entry.isDirectory()) {
      const trimmed = entry.name.trim();
      if (trimmed.length > 0) {
        names.push(trimmed);
      }
    }
  }

  return names;
}

// info 构建技能白名单
// info 限制 Agent 可用的技能范围，防止未授权技能执行
// info 合并 managed skill（入参）与 workspace 发现的 skill，去重后返回
// info managedSkills 为托管技能列表，cwd 为工作目录路径
// info 两者都为空时返回 undefined（表示不限制）
export function buildSkillWhitelist(
  managedSkills: string[] | undefined,
  cwd?: string,
): string[] | undefined {
  // info 过滤 managed skill 入参的空字符串和无效条目
  const validManaged = (managedSkills ?? []).filter(
    (s): s is string => typeof s === 'string' && s.trim().length > 0,
  );

  // info 发现 workspace 技能（cwd 未提供或无效时返回空数组）
  const workspaceSkills = cwd ? discoverWorkspaceSkills(cwd) : [];

  // info 合并并去重，保持稳定顺序：managed 优先，workspace 次之
  const merged = Array.from(new Set([...validManaged, ...workspaceSkills]));

  if (merged.length === 0) {
    // info 未提供任何技能且未发现 workspace 技能，不限制
    return undefined;
  }

  logger.info('[ClaudeCodeSettings] 构建技能白名单', {
    skillCount: merged.length,
    managedCount: validManaged.length,
    workspaceCount: workspaceSkills.length,
    skills: merged,
  });

  return merged;
}

// info 生成 workspace 路径无效的用户友好错误消息
// info path 为问题路径，reason 为具体原因说明
export function workspacePathErrorMessage(
  filePath: string,
  reason: string,
): string {
  // info 拼接路径与原因，便于用户定位问题
  return '工作目录无效: ' + filePath + '（原因: ' + reason + '）';
}

// info 解析真实路径，如果目标不存在则返回最近的已存在父路径
// info 用于在路径尚不存在时仍能进行包含关系判断
// info 通过逐级向上查找已存在祖先，再拼接剩余相对路径
export function resolveRealOrNearestExistingPath(filePath: string): string {
  try {
    // info 目标存在时直接返回规范化的真实路径
    return path.normalize(realpathSync(filePath));
  } catch {
    // info 目标不存在，从其父目录开始向上查找最近的已存在祖先
    let currentPath = path.dirname(filePath);
    let parentPath = path.dirname(currentPath);

    // info 当父路径不等于当前路径时继续向上（未到根目录）
    while (parentPath !== currentPath) {
      try {
        // info 尝试解析当前层级的真实路径
        const realCurrentPath = realpathSync(currentPath);
        // info 计算从不存在祖先到目标的相对后缀
        const relativeSuffix = path.relative(currentPath, filePath);
        // info 拼接真实祖先路径与剩余后缀
        return path.normalize(path.join(realCurrentPath, relativeSuffix));
      } catch {
        // info 当前层级也不存在，继续向上
        currentPath = parentPath;
        parentPath = path.dirname(currentPath);
      }
    }

    // info 已到达根目录仍无法解析，返回原始路径的规范化形式
    return path.normalize(filePath);
  }
}

// info 判断路径是否在 workspace 范围内
// info 使用 path.relative 判断包含关系，支持 symlink realpath 解析
// info 返回 true 表示路径在 workspaceRoot 内或等于 workspaceRoot
export function isPathWithinWorkspace(
  filePath: string,
  workspaceRoot: string,
): boolean {
  // info 解析 workspace 根的真实路径（处理 symlink）
  const resolvedRoot = resolveRealOrNearestExistingPath(
    path.resolve(workspaceRoot),
  );
  // info 解析目标路径的真实路径（处理 symlink）
  const resolvedTarget = resolveRealOrNearestExistingPath(
    path.resolve(filePath),
  );

  // info 计算目标相对于根的相对路径
  const relative = path.relative(resolvedRoot, resolvedTarget);

  // info 相对路径为空字符串表示目标即根；不以 '..' 开头且非绝对路径表示在根内
  if (
    !relative ||
    (relative !== '..' &&
      !relative.startsWith('..' + path.sep) &&
      !path.isAbsolute(relative))
  ) {
    return true;
  }

  // info 路径逃逸出 workspace 根
  return false;
}

// info 工作目录路径安全检查
// info 防止符号链接逃逸到用户目录
// info 对 SYSTEM 类型工作目录进行规范化路径检查
export function assertSystemWorkspacePath(cwd: string, reason: string): void {
  // info 检查空路径和空白路径
  if (!cwd || cwd.trim().length === 0) {
    throw new Error(
      '工作目录无效: ' + JSON.stringify(cwd) + '（原因: 路径为空）',
    );
  }
  try {
    // info 使用 resolveRealOrNearestExistingPath 解析符号链接（防止路径逃逸）
    // info 该函数对不存在的路径返回最近已存在父路径，因此需额外检查原始路径存在性
    // info 相比 realpathSync，该函数能处理路径部分不存在的情况，更健壮
    const resolvedPath = resolveRealOrNearestExistingPath(cwd);

    // info 原始路径必须存在（resolveRealOrNearestExistingPath 可能回退到父路径）
    if (!existsSync(cwd)) {
      throw new Error('工作目录无效: ' + cwd + '（原因: ' + reason + '）');
    }
    // info 检查解析后的真实路径是否存在
    if (!existsSync(resolvedPath)) {
      throw new Error(
        '工作目录无效: ' + resolvedPath + '（原因: ' + reason + '）',
      );
    }
    // info 检查是否为目录
    const stat = statSync(resolvedPath);
    if (!stat.isDirectory()) {
      throw new Error(
        '工作目录不是有效的目录: ' + resolvedPath + '（原因: ' + reason + '）',
      );
    }
    logger.info('[ClaudeCodeSettings] 工作目录路径安全验证通过', {
      cwd,
      resolvedPath,
      reason,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('工作目录无效')) {
      throw error;
    }
    throw new Error(
      '工作目录路径安全检查失败: ' +
        cwd +
        '（原因: ' +
        reason +
        '，错误: ' +
        (error instanceof Error ? error.message : String(error)) +
        '）',
    );
  }
}

// info 发现 .claude/plugins 目录中的插件
// info 扫描指定工作区目录下的 .claude/plugins 目录
// info 返回发现的插件路径列表
export async function discoverPlugins(cwd: string): Promise<string[]> {
  const plugins: string[] = [];

  try {
    const fs = await import('node:fs');
    const path = await import('node:path');

    // 检查 .claude/plugins 目录
    const pluginsDir = path.join(cwd, '.claude', 'plugins');
    if (!fs.existsSync(pluginsDir)) {
      return plugins;
    }

    // 读取目录内容
    const entries = fs.readdirSync(pluginsDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(pluginsDir, entry.name);
      if (entry.isDirectory()) {
        // info 检测标准 Claude Code 插件 manifest 文件
        // info 标准 manifest 路径: <plugin>/.claude-plugin/plugin.json
        const manifestPath = path.join(
          fullPath,
          '.claude-plugin',
          'plugin.json',
        );
        if (fs.existsSync(manifestPath)) {
          plugins.push(fullPath);
          logger.info('[settingsBuilder] 发现插件', {
            name: entry.name,
            path: fullPath,
          });
        }
      } else if (
        entry.isFile() &&
        (entry.name.endsWith('.js') || entry.name.endsWith('.mjs'))
      ) {
        // 直接引用的插件文件
        plugins.push(fullPath);
        logger.info('[settingsBuilder] 发现插件文件', {
          name: entry.name,
          path: fullPath,
        });
      }
    }
  } catch (error) {
    logger.warn('[settingsBuilder] 发现插件失败', { cwd, error });
  }

  return plugins;
}

// info 插件配置类型（采用 SDK 的 SdkPluginConfig 结构）
// info type='local' 表示本地目录插件，skipMcpDiscovery 跳过 MCP 自动发现
export interface PluginConfig {
  // info 插件类型，固定为 local
  type: 'local';
  // info 插件目录绝对路径
  path: string;
  // info 是否跳过 MCP 自动发现（私有 skill 插件目录需跳过）
  skipMcpDiscovery?: boolean;
}

// info 判断是否需要注入私有 Skill 插件目录
// info 外部 CLI 提供者或内置角色需要访问托管 skill，需注入私有插件目录
export function needsPrivateSkillPlugin(
  isExternalCli: boolean,
  builtinRole?: string,
): boolean {
  // info 外部 CLI 提供者使用用户自有配置目录，需注入私有 skill 插件
  if (isExternalCli) {
    return true;
  }

  // info 内置角色（如 assistant/skill-creator）需要访问预置 skill，需注入私有插件
  return Boolean(builtinRole && builtinRole.trim().length > 0);
}

// info 构建插件配置列表
// info 合并 workspace 发现的插件与私有 skill 插件目录（按需）
// info workspacePlugins 来自 discoverPlugins，私有插件目录由调用方提供
// info 返回 undefined 表示无插件（SDK 将跳过插件加载）
export async function buildPlugins(
  cwd: string,
  options: {
    // info 提供者是否为外部 CLI（决定是否注入私有 skill 插件）
    isExternalCli?: boolean;
    // info 内置角色标识（决定是否注入私有 skill 插件）
    builtinRole?: string;
    // info 私有 skill 插件目录路径（needsPrivateSkillPlugin 为 true 时注入）
    skillPluginDirectory?: string;
  },
): Promise<PluginConfig[] | undefined> {
  // info 发现 workspace 下的插件
  const workspacePluginPaths = await discoverPlugins(cwd);

  // info 将路径列表转换为 PluginConfig 格式
  const plugins: PluginConfig[] = workspacePluginPaths.map((p) => ({
    type: 'local',
    path: p,
  }));

  // info 按需注入私有 skill 插件目录
  const needsPrivate = needsPrivateSkillPlugin(
    options.isExternalCli ?? false,
    options.builtinRole,
  );

  if (needsPrivate && options.skillPluginDirectory) {
    plugins.push({
      type: 'local',
      path: options.skillPluginDirectory,
      // info 私有 skill 插件目录跳过 MCP 自动发现，避免重复加载
      skipMcpDiscovery: true,
    });
  }

  // info 无插件时返回 undefined，SDK 将跳过插件加载
  return plugins.length > 0 ? plugins : undefined;
}

// info MCP 工具缓存预热配置
// info 初始预热超时（毫秒）
const MCP_WARMUP_TIMEOUT_MS = 3000;
// info 超时后后台 reconcile 最大重试次数
const MCP_RECONCILE_MAX_RETRIES = 3;
// info 后台 reconcile 重试间隔（毫秒）
const MCP_RECONCILE_INTERVAL_MS = 2000;

// info MCP 工具缓存预热结果
// info completed=true 表示初始预热在超时前完成
interface McpWarmupResult {
  // info 是否在超时前完成
  completed: boolean;
  // info 仍需 reconcile 的服务器 ID 列表
  pendingServerIds: string[];
  // info 清理后台定时器（测试环境使用，防止 Jest 退出时定时器泄漏）
  cleanup?: () => void;
}

// info 单个服务器的预热探测结果
interface McpServerWarmupProbe {
  // info 服务器 ID
  id: string;
  // info 缓存是否已就绪
  ready: boolean;
}

// info 动态导入 MCP 目录服务的类型
interface McpCatalogServiceLike {
  // info 预热指定服务器的工具缓存
  warmCacheForServer?: (serverId: string) => Promise<void>;
  // info 查询指定服务器的缓存是否已完整
  isCacheReady?: (serverId: string) => boolean;
}

// info 动态加载 MCP 目录服务
// info 模块可能不存在（运行时可选依赖），失败时返回 null
async function loadMcpCatalogService(): Promise<McpCatalogServiceLike | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mcpModule: any = await import('../../../nodeServer/store/ai/mcp');
    const McpCatalogService = mcpModule?.McpCatalogService;
    if (McpCatalogService?.warmCacheForServer) {
      return McpCatalogService as McpCatalogServiceLike;
    }
    return null;
  } catch {
    // info 模块不存在时静默返回 null
    return null;
  }
}

// info 预热单个 MCP 服务器的工具缓存
// info 返回 true 表示缓存已完整（无需继续 reconcile）
async function warmupSingleServer(
  service: McpCatalogServiceLike,
  serverId: string,
): Promise<boolean> {
  try {
    await service.warmCacheForServer?.(serverId);
    // info 若服务提供就绪检查，则按其结果判定；否则视为已就绪
    if (service.isCacheReady) {
      return service.isCacheReady(serverId);
    }
    return true;
  } catch {
    // info 单次预热失败视为未就绪，继续 reconcile
    return false;
  }
}

// info 后台持续 reconcile 工具缓存
// info 初始预热超时后调用，按固定间隔重试直到全部就绪或达到最大次数
// info 返回定时器句柄，便于测试和外部清理
// info 当 reconcile 终止（全部就绪或达到上限）时，若提供 onReconcileSettled 回调则触发
// info 用于链式刷新 toolPolicySnapshot 与 mcpToolMetadata，让 UI 与权限解析采用最新缓存
function scheduleMcpCacheReconcile(
  serverIds: string[],
  options?: {
    // info 最大重试次数
    maxRetries?: number;
    // info 重试间隔（毫秒）
    intervalMs?: number;
    // info 测试注入的就绪探针（覆盖服务的 isCacheReady）
    isCacheReady?: (serverId: string) => boolean;
    // info reconcile 终止后的链式更新回调（全部就绪或达到上限时触发一次）
    onReconcileSettled?: () => Promise<void> | void;
  },
): NodeJS.Timeout | null {
  if (serverIds.length === 0) {
    // info 没有待处理服务器时立即触发链式回调（视作已就绪）
    void triggerReconcileSettled(options?.onReconcileSettled);
    return null;
  }

  const maxRetries = options?.maxRetries ?? MCP_RECONCILE_MAX_RETRIES;
  const intervalMs = options?.intervalMs ?? MCP_RECONCILE_INTERVAL_MS;
  const probeIsCacheReady = options?.isCacheReady;
  const onReconcileSettled = options?.onReconcileSettled;

  // info 剩余待 reconcile 的服务器集合
  let pendingIds = [...serverIds];
  let attempt = 0;
  // info 标记链式回调是否已触发，确保只调用一次
  let settledFired = false;

  // info 触发链式回调（仅一次，错误被吞掉并记录日志）
  const fireSettledOnce = async (): Promise<void> => {
    if (settledFired || !onReconcileSettled) return;
    settledFired = true;
    await triggerReconcileSettled(onReconcileSettled);
  };

  // info 单次 reconcile 循环
  const runOnce = async (): Promise<void> => {
    if (pendingIds.length === 0) {
      return;
    }
    attempt += 1;

    const service = await loadMcpCatalogService();
    if (!service) {
      logger.warn('[ClaudeCodeSettings] MCP 目录服务不可用，停止 reconcile');
      pendingIds = [];
      await fireSettledOnce();
      return;
    }

    // info 若注入了就绪探针，则用它覆盖服务的就绪检查
    const probeService: McpCatalogServiceLike = probeIsCacheReady
      ? {
          warmCacheForServer: service.warmCacheForServer,
          isCacheReady: probeIsCacheReady,
        }
      : service;

    // info 并行 reconcile 本轮所有待处理服务器
    const results = await Promise.all(
      pendingIds.map(async (id) => {
        const ready = await warmupSingleServer(probeService, id);
        return { id, ready };
      }),
    );

    pendingIds = results.filter((r) => !r.ready).map((r) => r.id);

    logger.info('[ClaudeCodeSettings] MCP 工具缓存 reconcile 进度', {
      attempt,
      remaining: pendingIds.length,
      total: serverIds.length,
    });

    // info 全部就绪或达到最大次数时停止
    if (pendingIds.length === 0 || attempt >= maxRetries) {
      if (pendingIds.length > 0) {
        logger.warn('[ClaudeCodeSettings] MCP 工具缓存 reconcile 未完全就绪', {
          remaining: pendingIds,
          attempts: attempt,
        });
      } else {
        logger.info('[ClaudeCodeSettings] MCP 工具缓存 reconcile 全部就绪', {
          attempts: attempt,
        });
      }
      // info 链式刷新策略与元数据（即使未完全就绪也触发，使用最新缓存）
      await fireSettledOnce();
      return;
    }

    // info 调度下一轮
    timer = setTimeout(runOnce, intervalMs);
  };

  // info 启动首次 reconcile（延迟一个间隔，给初始预热一个恢复窗口）
  let timer: NodeJS.Timeout = setTimeout(runOnce, intervalMs);

  return timer;
}

// info 安全触发 reconcile 链式回调
// info 捕获回调异常并记录日志，避免后台任务异常影响主流程
async function triggerReconcileSettled(
  callback?: () => Promise<void> | void,
): Promise<void> {
  if (!callback) return;
  try {
    await callback();
  } catch (error) {
    logger.warn(
      '[ClaudeCodeSettings] MCP 工具缓存 reconcile 链式回调执行失败',
      { error: error instanceof Error ? error.message : String(error) },
    );
  }
}

// info MCP 工具缓存预热
// info 异步预热 MCP 工具缓存，降低首次查询延迟
// info 3 秒超时避免阻塞启动；超时后在后台继续 reconcile 直到缓存完整
// info 超时分支可选触发 onReconcile 回调，用于链式更新 toolPolicySnapshot 与 mcpToolMetadata
export async function warmAgentMcpToolCaches(
  mcpConfigs?: McpServerConfig[],
  options?: {
    // info 初始预热超时（毫秒）
    timeoutMs?: number;
    // info 后台 reconcile 配置
    reconcile?: {
      maxRetries?: number;
      intervalMs?: number;
    };
    // info 测试注入：用于检查缓存是否就绪
    isCacheReady?: (serverId: string) => boolean;
    // info 后台 reconcile 完成后的链式更新回调（用于刷新策略快照与工具元数据）
    // info 仅在初始预热超时（completed=false）分支被调用
    onReconcile?: () => Promise<void> | void;
  },
): Promise<McpWarmupResult> {
  if (!mcpConfigs || mcpConfigs.length === 0) {
    return { completed: true, pendingServerIds: [] };
  }

  const timeoutMs = options?.timeoutMs ?? MCP_WARMUP_TIMEOUT_MS;
  const startTime = Date.now();

  // info 仅预热未禁用的服务器
  const activeConfigs = mcpConfigs.filter((c) => c.isActive !== false);
  const activeIds = activeConfigs.map((c) => c.id);

  if (activeIds.length === 0) {
    return { completed: true, pendingServerIds: [] };
  }

  const service = await loadMcpCatalogService();
  if (!service) {
    logger.info('[ClaudeCodeSettings] MCP 目录服务不可用，跳过预热');
    return { completed: false, pendingServerIds: activeIds };
  }

  // info 初始并行预热所有活跃服务器
  // info 若提供 isCacheReady 注入则覆盖服务的就绪检查
  const probeService: McpCatalogServiceLike = options?.isCacheReady
    ? {
        warmCacheForServer: service.warmCacheForServer,
        isCacheReady: options.isCacheReady,
      }
    : service;

  let initialCompleted = false;

  const warmupAll = Promise.all(
    activeIds.map(async (id): Promise<McpServerWarmupProbe> => ({
      id,
      ready: await warmupSingleServer(probeService, id),
    })),
  ).then((results) => {
    initialCompleted = true;
    return results;
  });

  // info 超时控制：超时视为本轮未完全完成，触发后台 reconcile
  let timeoutTimer: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<McpServerWarmupProbe[]>((resolve) => {
    timeoutTimer = setTimeout(() => {
      timeoutTimer = undefined;
      resolve([]);
    }, timeoutMs);
  });

  const raceResults = await Promise.race([warmupAll, timeoutPromise]);

  // info 清理超时定时器（warmupAll 先完成时 timeoutTimer 仍在运行）
  if (timeoutTimer !== undefined) {
    clearTimeout(timeoutTimer);
    timeoutTimer = undefined;
  }

  const elapsed = Date.now() - startTime;

  // info 初始预热在超时前完成
  if (initialCompleted) {
    const pending = raceResults.filter((r) => !r.ready).map((r) => r.id);
    logger.info('[ClaudeCodeSettings] MCP 工具缓存预热完成', {
      elapsed,
      serverCount: activeIds.length,
      pendingCount: pending.length,
    });
    // info 即使初始完成但有未就绪的，继续后台 reconcile 保证最终一致
    if (pending.length > 0) {
      const reconcileTimer = scheduleMcpCacheReconcile(pending, {
        ...options?.reconcile,
        isCacheReady: options?.isCacheReady,
        // info 初始完成分支：缓存已收敛时链式刷新策略与元数据
        onReconcileSettled: options?.onReconcile,
      });
      return {
        completed: true,
        pendingServerIds: pending,
        cleanup: reconcileTimer
          ? () => clearTimeout(reconcileTimer)
          : undefined,
      };
    }
    return { completed: true, pendingServerIds: pending };
  }

  // info 初始预热超时：继续在后台 reconcile 全部活跃服务器
  logger.warn('[ClaudeCodeSettings] MCP 工具缓存预热超时，启动后台 reconcile', {
    elapsed,
    timeoutMs,
    serverCount: activeIds.length,
  });

  const reconcileTimer = scheduleMcpCacheReconcile(activeIds, {
    ...options?.reconcile,
    isCacheReady: options?.isCacheReady,
    // info 超时分支：链式刷新 toolPolicySnapshot 与 mcpToolMetadata
    // info 让后续 turn 的工具卡片的权限解析与缓存预热后实际暴露的工具保持一致
    onReconcileSettled: options?.onReconcile,
  });

  return {
    completed: false,
    pendingServerIds: activeIds,
    cleanup: reconcileTimer ? () => clearTimeout(reconcileTimer) : undefined,
  };
}

// info 调整 MCP 允许的工具列表
// info 预热超时后确保工具列表仍可用
// info autonomy-tools/cli-tools 工具经 toBuiltinRuntimeName 由裸名集合转换为完整运行时名
export function buildDefaultAllowedToolsForMcp(
  assistantMcpEnabled: boolean,
): string[] {
  const allowedTools = [
    `mcp__${YUNA_BUILTIN_MCP_SERVER}__*`,
    'mcp__agent-memory__*',
    ...AUTONOMY_TOOLS_AUTO_APPROVED.map((tool) =>
      toBuiltinRuntimeName(AUTONOMY_TOOLS_MCP_SERVER, tool),
    ),
    ...CLI_TOOLS_AUTO_APPROVED.map((tool) =>
      toBuiltinRuntimeName(CLI_TOOLS_MCP_SERVER, tool),
    ),
  ];
  if (assistantMcpEnabled) {
    allowedTools.push('mcp__assistant__*');
  }
  return allowedTools;
}

// info 将下划线/连字符分隔的标识符转换为 camelCase
// info 例如 'my_tool' / 'my-tool' → 'myTool'，用于生成 MCP 工具名别名
function toCamelCase(input: string): string {
  if (!input) return '';
  // info 拆分下划线、连字符、空格、点等常见分隔符
  const parts = input.split(/[_\-\s.]+/);
  if (parts.length === 0) return '';
  // info 首段保持原样（首字母不大写），后续段首字母大写
  const head = parts[0].replace(/[^a-zA-Z0-9]/g, '');
  const tail = parts.slice(1).map((p) => {
    const cleaned = p.replace(/[^a-zA-Z0-9]/g, '');
    if (cleaned.length === 0) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  });
  return head + tail.join('');
}

// info MCP 工具元数据条目（含服务器标识与显示名）
export interface McpToolDisplayMetadata {
  // info 工具类别，固定为 'mcp'
  type: 'mcp';
  // info 服务器 ID
  serverId: string;
  // info 服务器名称
  serverName: string;
  // info 工具原始名
  name: string;
  // info 工具描述
  description?: string;
}

// info MCP 工具元数据输入条目（外部传入的最小结构）
export interface McpToolMetadataInput {
  // info 服务器 ID（缺失时回退为 name）
  id?: string;
  // info 服务器名称
  name?: string;
  // info 工具列表
  tools?: Array<{
    // info 工具原始名
    name: string;
    // info 工具描述
    description?: string;
  }>;
}

// info 向元数据映射注册单个别名（key 为空时跳过）
function addMcpToolMetadataAlias(
  metadataByName: Record<string, McpToolDisplayMetadata>,
  key: string | undefined,
  metadata: McpToolDisplayMetadata,
): void {
  if (!key || key.length === 0) return;
  metadataByName[key] = metadata;
}

// info 为单个工具生成多种别名并写入映射
// info 用于 UI 工具卡片元数据匹配（不同来源使用不同命名风格）
function addMcpToolMetadataAliases(
  metadataByName: Record<string, McpToolDisplayMetadata>,
  serverId: string,
  serverName: string,
  toolName: string,
  toolDescription?: string,
): void {
  const metadata: McpToolDisplayMetadata = {
    type: 'mcp',
    serverId,
    serverName,
    name: toolName,
    description: toolDescription,
  };

  // info 别名 1: 工具原始名（无前缀，用于裸名匹配）
  addMcpToolMetadataAlias(metadataByName, toolName, metadata);
  // info 别名 2: mcp__{serverId}__{toolName}
  addMcpToolMetadataAlias(
    metadataByName,
    `mcp__${serverId}__${toolName}`,
    metadata,
  );
  // info 别名 3: mcp__{serverId}__{camelToolName}
  addMcpToolMetadataAlias(
    metadataByName,
    `mcp__${serverId}__${toCamelCase(toolName)}`,
    metadata,
  );
  // info 别名 4: mcp__{serverName}__{toolName}
  addMcpToolMetadataAlias(
    metadataByName,
    `mcp__${serverName}__${toolName}`,
    metadata,
  );
  // info 别名 5: mcp__{camelServerName}__{toolName}
  addMcpToolMetadataAlias(
    metadataByName,
    `mcp__${toCamelCase(serverName)}__${toolName}`,
    metadata,
  );
}

// info 构建 MCP 工具元数据
// info 为每个工具生成 5 个别名（id/name + camelCase 笛卡尔积）
// info 用于在 UI 中显示友好的工具名称，兼容多种命名风格的来源
export function buildMcpToolMetadata(
  mcpConfigs?: Record<string, McpToolMetadataInput>,
): Record<string, McpToolDisplayMetadata> {
  const metadata: Record<string, McpToolDisplayMetadata> = {};

  if (!mcpConfigs) return metadata;

  for (const [configKey, config] of Object.entries(mcpConfigs)) {
    if (!config?.tools) continue;
    // info 服务器 ID 优先使用 config.id，缺失时回退到映射 key
    const serverId = config.id ?? configKey;
    // info 服务器名称优先使用 config.name，缺失时回退到映射 key
    const serverName = config.name ?? configKey;

    for (const tool of config.tools) {
      addMcpToolMetadataAliases(
        metadata,
        serverId,
        serverName,
        tool.name,
        tool.description,
      );
    }
  }

  logger.info('[settingsBuilder] 已构建 MCP 工具元数据', {
    toolCount: Object.keys(metadata).length,
  });

  return metadata;
}

// info 调整 MCP 工具白名单
// info 根据 MCP 配置，调整允许的工具列表
// info 确保 MCP 工具被正确添加到白名单
export function adjustAllowedToolsForMcp(
  allowedTools: string[] | undefined,
  mcpConfigs?: Record<
    string,
    { name?: string; tools?: Array<{ name: string }> }
  >,
): string[] | undefined {
  if (!mcpConfigs || Object.keys(mcpConfigs).length === 0) {
    return allowedTools;
  }

  const result = allowedTools ? [...allowedTools] : [];
  const seen = new Set(result);

  for (const [serverName, config] of Object.entries(mcpConfigs)) {
    if (config?.tools) {
      for (const tool of config.tools) {
        const fullName = `mcp__${serverName}__${tool.name}`;
        if (!seen.has(fullName)) {
          result.push(fullName);
          seen.add(fullName);
        }
      }
    }
  }

  if (result.length !== (allowedTools?.length ?? 0)) {
    logger.info('[settingsBuilder] 已调整 MCP 工具白名单', {
      originalCount: allowedTools?.length ?? 0,
      adjustedCount: result.length,
    });
  }

  return result;
}

// info 准备 Claude Code 工作区目录
// info 确保工作区目录存在，如果不存在则创建
// info 验证路径合法性，防止访问非法路径
export async function prepareClaudeCodeWorkspaceDirectory(
  cwd: string,
): Promise<void> {
  // 断言工作区路径安全
  assertSystemWorkspacePath(cwd, 'workspace 目录准备');

  try {
    const fs = await import('node:fs');
    const path = await import('node:path');

    // 确保目录存在
    if (!fs.existsSync(cwd)) {
      fs.mkdirSync(cwd, { recursive: true });
      logger.info('[settingsBuilder] 已创建 workspace 目录', { cwd });
    }

    // 验证目录可写
    const testFile = path.join(cwd, `.claude-workspace-test-${Date.now()}.tmp`);
    fs.writeFileSync(testFile, 'test');
    fs.unlinkSync(testFile);

    logger.info('[settingsBuilder] workspace 目录可用', { cwd });
  } catch (error) {
    logger.warn('[settingsBuilder] workspace 目录准备失败', { cwd, error });
    throw new Error(`workspace 目录不可用: ${cwd}`);
  }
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
  hooks?: Options['hooks'];
  permissionMode: string;
  systemPrompt: string;
  model?: string;
  allowedTools?: string[];
  disallowedTools?: string[];
  skills?: string[];
  plugins?: PluginConfig[];
}> {
  const {
    cwd,
    routeFacts,
    mcpConfigs,
    permissionMode,
    systemPrompt,
    allowedTools,
    disallowedTools,
    model,
    extraEnv,
    toolPolicyRules,
    assistantMcpEnabled,
  } = params;

  // info 工作目录安全断言：校验 cwd 非空、非根目录、路径存在
  // info 无效时直接抛出 Error，阻止会话启动
  assertSystemWorkspacePath(cwd, '会话启动工作目录验证');

  // info 预热 MCP 工具缓存（降低首次查询延迟，不阻塞主流程）
  // info 若调用方提供 onMcpReconcile，则在超时分支链式刷新策略快照与工具元数据
  await warmAgentMcpToolCaches(mcpConfigs, {
    onReconcile: params.onMcpReconcile,
  });

  // info 构建环境变量
  // info 注意：不全量继承 process.env，防止 ~/.claude 凭据或 shell 环境变量污染 SDK 认证
  // info 仅继承必要的系统变量和代理配置，其余由 extraEnv 显式注入
  const env: Record<string, string | undefined> = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    APPDATA: process.env.APPDATA,
    LOCALAPPDATA: process.env.LOCALAPPDATA,
    TEMP: process.env.TEMP,
    TMP: process.env.TMP,
    SYSTEMROOT: process.env.SYSTEMROOT,
    COMSPEC: process.env.COMSPEC,
    LANG: process.env.LANG,
    TERM: process.env.TERM,
    SHELL: process.env.SHELL,
    // info 代理配置
    HTTP_PROXY: process.env.HTTP_PROXY,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    NO_PROXY: process.env.NO_PROXY,
    http_proxy: process.env.http_proxy,
    https_proxy: process.env.https_proxy,
    no_proxy: process.env.no_proxy,
    ...extraEnv,
  };

  // info 隔离 SDK 配置目录：指向应用私有目录，防止读取 ~/.claude 中的 OAuth 凭据覆盖 API Key
  // info 此机制确保 SDK 只使用应用注入的凭据，而非用户全局登录信息
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { app: electronApp } = require('electron');
  env.CLAUDE_CONFIG_DIR = path.join(
    electronApp.getPath('userData'),
    'agents',
    '.claude',
  );

  // info 模型路由环境变量
  // info gateway 路由：动态启动 ApiGateway 并获取网关地址
  if (routeFacts.routing === 'gateway') {
    const gatewayRuntime = await resolveApiGatewayRuntime();
    if (gatewayRuntime) {
      env.ANTHROPIC_BASE_URL = gatewayRuntime.baseUrl;
      // info P0: 网关路由统一注入网关自生成 key（sk-yuna-*，与 auth 中间件同源校验），
      // info 真实 provider key 不注入 SDK，由网关经 x-yuna-provider-key header 从账户配置解析上游
      env.ANTHROPIC_API_KEY = gatewayRuntime.apiKey;
      // info 同时设置 ANTHROPIC_AUTH_TOKEN，双保险确保 SDK 使用指定凭据
      // info SDK 认证优先级：ANTHROPIC_API_KEY > ANTHROPIC_AUTH_TOKEN > ~/.claude/.credentials.json
      // info 但某些 SDK 版本会对 ANTHROPIC_API_KEY 做 Bearer 前缀处理，AUTH_TOKEN 更可靠
      env.ANTHROPIC_AUTH_TOKEN = gatewayRuntime.apiKey;
    } else if (routeFacts.baseUrl) {
      // info 网关启动失败时，使用预设的 baseUrl 作为降级直连 provider
      env.ANTHROPIC_BASE_URL = routeFacts.baseUrl;
      // info 降级直连时必须注入真实 key，否则上游认证失败
      if (routeFacts.apiKey) {
        env.ANTHROPIC_API_KEY = routeFacts.apiKey;
        env.ANTHROPIC_AUTH_TOKEN = routeFacts.apiKey;
      }
    }

    // info 从 params 中提取 providerKey，通过自定义 header 传递给 Gateway
    // info Gateway 通过该 header 解析真实 provider，而不是依赖 body.model 的格式
    const gatewayProviderKey = (params as { providerKey?: string }).providerKey;
    if (gatewayProviderKey) {
      const existingHeaders = env.ANTHROPIC_CUSTOM_HEADERS;
      const providerHeader = `${GATEWAY_PROVIDER_KEY_HEADER}: ${gatewayProviderKey}`;
      env.ANTHROPIC_CUSTOM_HEADERS = existingHeaders
        ? `${existingHeaders}\n${providerHeader}`
        : providerHeader;
      logger.info(
        `[ClaudeCodeSettings] 注入 Gateway provider header: ${gatewayProviderKey}`,
      );
    }
  } else {
    // info direct / external-cli 路由：使用 routeFacts 中的地址
    if (routeFacts.baseUrl) {
      env.ANTHROPIC_BASE_URL = routeFacts.baseUrl;
    }
    if (routeFacts.apiKey) {
      env.ANTHROPIC_API_KEY = routeFacts.apiKey;
      // info direct 路由同样设置 AUTH_TOKEN 双保险
      env.ANTHROPIC_AUTH_TOKEN = routeFacts.apiKey;
    }
  }

  // info external-cli 路由：删除认证环境变量，让 SDK 回落到 OAuth 凭据
  if (routeFacts.routing === 'external-cli') {
    delete env.ANTHROPIC_API_KEY;
    delete env.ANTHROPIC_AUTH_TOKEN;
  }

  if (routeFacts.model) {
    env.ANTHROPIC_MODEL = routeFacts.model;
  }

  // info P2-4: 多模型路由
  // info 设置 opus/sonnet/haiku 三档模型环境变量
  // info 主模型 -> opus,planModel -> sonnet,smallModel -> haiku
  // info 各档缺省时回退到主模型(agent?.planModel ?? agent.model)
  const resolvedModel = model ?? routeFacts.model;
  if (resolvedModel) {
    env.ANTHROPIC_DEFAULT_OPUS_MODEL = resolvedModel;
    env.ANTHROPIC_DEFAULT_SONNET_MODEL = params.planModel ?? resolvedModel;
    env.ANTHROPIC_DEFAULT_HAIKU_MODEL = params.smallModel ?? resolvedModel;
  }

  // info Anthropic 缓存控制设置（来自 shared/ai/anthropicCache）
  // info 从 provider 设置中解析缓存配置，供 Claude Agent SDK 内部使用
  // info 当前通过环境变量传递给 SDK，后续可扩展为直接注入 SDK options
  const cacheSettings = resolveAnthropicCacheSettings({ settings: {} });
  if (cacheSettings.enabled) {
    env.ANTHROPIC_CACHE_ENABLED = 'true';
    env.ANTHROPIC_CACHE_TOKEN_THRESHOLD = String(cacheSettings.tokenThreshold);
    env.ANTHROPIC_CACHE_SYSTEM_MESSAGE = cacheSettings.cacheSystemMessage
      ? 'true'
      : 'false';
    env.ANTHROPIC_CACHE_LAST_N_MESSAGES = String(
      cacheSettings.cacheLastNMessages,
    );
  }

  // info 应用受限环境变量黑名单安全默认值
  // info 遍历 BLOCKED_ENV_KEYS，强制覆盖为安全默认值，禁止外部注入
  for (const blockedKey of BLOCKED_ENV_KEYS) {
    const safeDefault = BLOCKED_ENV_DEFAULTS[blockedKey];
    if (safeDefault !== undefined) {
      // info 检测到外部注入的受限键时记录 warn 日志
      if (env[blockedKey] !== undefined && env[blockedKey] !== safeDefault) {
        logger.warn(
          '[ClaudeCodeSettings] 检测到受限环境变量被外部注入，已强制重置: ' +
            blockedKey,
        );
      }
      // info 强制写入安全默认值
      env[blockedKey] = safeDefault;
    }
  }

  // info 构建 MCP 服务器
  let mcpServers = await buildMcpServers(mcpConfigs);

  // info 注入 Agent 记忆 MCP Server（per-agent, 与全局 builtin 不同）
  // info 随 agent 会话生命周期管理
  if (params.agentId) {
    const { createAgentMemoryServer } =
      await import('../../mcp/builtins/agentMemory/index');
    const { getAgentsDataRoot } =
      await import('../../agents/agentDataDirectory');
    const agentsDataRoot = getAgentsDataRoot();
    const agentMemoryMcp = createAgentMemoryServer(
      params.agentId,
      agentsDataRoot,
    );
    const mcpServersMap = (mcpServers ?? {}) as Record<string, unknown>;
    mcpServersMap['agent-memory'] = {
      type: 'sdk',
      name: 'agent-memory',
      instance: agentMemoryMcp,
    };
    mcpServers = mcpServersMap;
  }

  // info 构建插件配置（workspace 发现的插件 + 私有 skill 插件目录）
  // info 外部 CLI 提供者或内置角色需注入私有 skill 插件目录
  const plugins = await buildPlugins(cwd, {
    isExternalCli: params.providerIsExternalCli,
    builtinRole: params.builtinRole,
    skillPluginDirectory: params.skillPluginDirectory,
  });

  // info 构建技能白名单（合并 managed skill 与 workspace 发现的 skill）
  const skills = buildSkillWhitelist(params.skills, params.cwd);

  // info 构建工具权限（含 PreToolUse hooks + agent 自定义规则）
  // info 传入 sessionId 以启用 steerHook，支持运行中重定向消息注入
  const toolPermissions = buildToolPermissions(
    permissionMode ?? 'default',
    toolPolicyRules,
    { sessionId: params.sessionId, cwd, disabledTools: disallowedTools },
  );

  // info 注册 askUserPreToolHook 到 PreToolUse 链
  // info 在 bypassPermissions 和 auto 模式下捕获 AskUserQuestion 工具调用
  // info 当前实现默认放行，后续可扩展为弹窗确认逻辑
  {
    const resolvedPermissionMode = normalizeClaudePermissionMode(
      permissionMode ?? 'default',
    );
    const askUserHook = askUserPreToolHook(
      {} as unknown as import('electron').IpcMainInvokeEvent,
      resolvedPermissionMode,
    );
    const hooksPreToolUse = (
      toolPermissions.hooks as { PreToolUse?: PreToolUseHook[] }
    )?.PreToolUse;
    if (hooksPreToolUse) {
      hooksPreToolUse.push(askUserHook);
    }
  }

  // info 构建系统提示词（含安全策略和交付物报告）
  const finalSystemPrompt =
    systemPrompt ??
    buildSystemPrompt({
      planModeInstructions: undefined,
      channelMode: params.channelMode,
    });

  // info 处理模型 [1m] 上下文窗口后缀
  // info 第三方兼容后端需要 [1m] 后缀才会启用百万级上下文
  let finalModel = model;
  if (params.declaredContextWindow) {
    const suffixedModel = with1mSuffix(
      model ?? routeFacts.model,
      routeFacts.baseUrl,
      params.declaredContextWindow,
    );
    if (suffixedModel && suffixedModel !== model) {
      finalModel = suffixedModel;
      logger.info('[ClaudeCodeSettings] 模型已追加 [1m] 后缀', {
        original: model,
        suffixed: suffixedModel,
      });
    }
  }

  // info 构建 allowedTools 和 disallowedTools 配置
  // info SDK 的 Options 类型支持 tools 字段为 string[] 或 preset 对象
  // info 此处使用 allowedTools/disallowedTools 实现细粒度控制

  // info 判定内置 assistant 服务器是否启用（10.1.4 集成：默认白名单注入）
  // info 未显式传入 assistantMcpEnabled 时，从 mcpConfigs 检测活跃的 assistant 内置服务器
  const resolvedAssistantMcpEnabled =
    assistantMcpEnabled ??
    (mcpConfigs ?? []).some(
      (cfg) =>
        cfg.isActive &&
        (cfg.name === 'assistant' || cfg.builtinId === 'builtin.assistant'),
    );

  const result: {
    cwd: string;
    env: Record<string, string | undefined>;
    mcpServers: Record<string, unknown> | undefined;
    canUseTool: Options['canUseTool'];
    hooks?: Options['hooks'];
    permissionMode: string;
    systemPrompt: string;
    model?: string;
    allowedTools?: string[];
    disallowedTools?: string[];
    skills?: string[];
    plugins?: PluginConfig[];
  } = {
    cwd,
    env,
    mcpServers,
    canUseTool: toolPermissions.canUseTool,
    hooks: toolPermissions.hooks,
    permissionMode: permissionMode ?? 'default',
    systemPrompt: finalSystemPrompt,
    model: finalModel,
  };

  // info 显式传入 allowedTools 时以其为准，否则注入内置服务器默认白名单
  const effectiveAllowedTools =
    allowedTools && allowedTools.length > 0
      ? allowedTools
      : buildDefaultAllowedToolsForMcp(resolvedAssistantMcpEnabled);
  if (effectiveAllowedTools.length > 0) {
    result.allowedTools = effectiveAllowedTools;
  }
  // info 合并运行时条件禁用与调用方显式禁用，避免 SDK 绕过条件判定
  const mergedDisallowedTools = [
    ...new Set([
      ...(toolPermissions.disallowedTools ?? []),
      ...(disallowedTools ?? []),
    ]),
  ];
  if (mergedDisallowedTools.length > 0) {
    result.disallowedTools = mergedDisallowedTools;
  }
  if (skills && skills.length > 0) {
    result.skills = skills;
  }
  if (plugins && plugins.length > 0) {
    result.plugins = plugins;
  }

  return result;
}

// info 构建环境变量
// info 构建 Claude Code 运行时所需的环境变量，包括：
// info - ANTHROPIC_MODEL 模型覆盖
// info - 多模型路由(planModel/smallModel 分别映射 sonnet/haiku)
// info - 代理设置（HTTP_PROXY、HTTPS_PROXY、NO_PROXY）
// info - 平台特定路径
// info - 路径扩展
// info - 登录 shell 环境变量合并
// info - Git Bash 自动发现
// info - 系统变量（ELECTRON_RUN_AS_NODE、CLAUDE_CONFIG_DIR 等）
// info - 用户自定义环境变量
// info - BLOCKED_ENV_KEYS 过滤
// info - external-cli 认证清除
export function buildEnvironment(options?: {
  model?: string;
  // info 计划模型(映射到 ANTHROPIC_DEFAULT_SONNET_MODEL),缺省时回退到主模型
  planModel?: string;
  // info 小模型(映射到 ANTHROPIC_DEFAULT_HAIKU_MODEL),缺省时回退到主模型
  smallModel?: string;
  proxy?: { http?: string; https?: string; noProxy?: string };
  platformPaths?: Record<string, string>;
  // info 增强选项：用户自定义环境变量
  userEnvVars?: Record<string, string | undefined>;
  // info 增强选项：Claude Code 配置目录
  configDir?: string;
  // info 增强选项：是否为 external-cli 路由
  isExternalCli?: boolean;
  // info 增强选项：认证头信息（用于 external-cli 清除）
  authHeaders?: Record<string, string>;
  // info 增强选项：登录 shell 环境变量
  shellEnv?: Record<string, string | undefined>;
}): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = {};

  // info 1. 模型覆盖
  if (options?.model) {
    env.ANTHROPIC_MODEL = options.model;
    // info 设置默认模型变体（opus/sonnet/haiku），确保各模型回退一致
    // info opus 始终使用主模型(最强模型用于复杂推理)
    env.ANTHROPIC_DEFAULT_OPUS_MODEL = options.model;
    // info P2-4: 多模型路由
    // info sonnet 映射到 planModel(计划模型,用于中等复杂度任务),缺省回退到主模型
    env.ANTHROPIC_DEFAULT_SONNET_MODEL = options.planModel ?? options.model;
    // info haiku 映射到 smallModel(小模型,用于轻量快速任务),缺省回退到主模型
    env.ANTHROPIC_DEFAULT_HAIKU_MODEL = options.smallModel ?? options.model;
  }

  // info 2. 代理设置
  if (options?.proxy?.http) {
    env.HTTP_PROXY = options.proxy.http;
  }
  if (options?.proxy?.https) {
    env.HTTPS_PROXY = options.proxy.https;
  }
  if (options?.proxy?.noProxy) {
    env.NO_PROXY = options.proxy.noProxy;
  }

  // info 3. 平台特定路径
  if (options?.platformPaths) {
    for (const [key, value] of Object.entries(options.platformPaths)) {
      if (value) {
        env[key] = value;
      }
    }
  }

  // info 4. 系统环境变量
  // info 注入 Electron 和 Claude Code 运行所需的系统级变量
  if (options?.configDir) {
    env.CLAUDE_CONFIG_DIR = options.configDir;
  }
  env.ELECTRON_RUN_AS_NODE = '1';
  env.ELECTRON_NO_ATTACH_CONSOLE = '1';
  env.ENABLE_TOOL_SEARCH = 'true';
  env.CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS = '1';

  // info 5. 登录 shell 环境变量合并
  // info 从 shellEnv 中选取关键变量合并到 env，避免覆盖已有值
  const SHELL_ENV_KEYS = [
    'HOME',
    'USER',
    'SHELL',
    'LANG',
    'LC_ALL',
    'PATH',
    'NODE_PATH',
    'PYTHONPATH',
  ];
  if (options?.shellEnv) {
    for (const key of SHELL_ENV_KEYS) {
      if (options.shellEnv[key] && !env[key]) {
        env[key] = options.shellEnv[key];
      }
    }
  }

  // info 6. Git Bash 自动发现（Windows 平台）
  // info 自动检测 Git Bash 路径并添加到 PATH 中，确保 Claude Code 可以找到 bash
  if (process.platform === 'win32' && options?.shellEnv?.PATH) {
    const gitBashPaths = options.shellEnv.PATH.split(';').filter(
      (p) => p.toLowerCase().includes('git') && p.toLowerCase().includes('bin'),
    );
    if (gitBashPaths.length > 0) {
      logger.info('[buildEnvironment] 自动发现 Git Bash 路径', {
        paths: gitBashPaths,
      });
    }
  }

  // info 7. 用户自定义环境变量
  // info 用户通过 agent.configuration.env_vars 配置的自定义变量
  // info 应用 USER_ENV_BLOCKED_KEYS 黑名单：禁止覆盖会话凭据与会话控制类变量
  // info 大小写不敏感匹配，命中时记录 warn 并跳过
  if (options?.userEnvVars) {
    for (const [key, value] of Object.entries(options.userEnvVars)) {
      if (value === undefined || value === null) continue;
      // info 大小写不敏感匹配黑名单
      if (USER_ENV_BLOCKED_KEYS.has(key.toUpperCase())) {
        logger.warn('[buildEnvironment] 拦截用户自定义环境变量覆盖', { key });
        continue;
      }
      env[key] = value;
    }
  }

  // info 8. 终端安全过滤：兜底删除可能从 process.env 残留的凭据类变量
  // info 仅清理凭据类（CHILD_PROCESS_CREDENTIAL_KEYS），会话控制类（ANTHROPIC_MODEL 等）由本函数主动设置，保留
  // info 避免子进程持有上游来源（如 shell 登录环境）泄露的第三方 API Key
  for (const credentialKey of CHILD_PROCESS_CREDENTIAL_KEYS) {
    delete env[credentialKey];
  }

  // info 9. external-cli 认证清除
  // info 当使用 external-cli 路由时，清除认证头防止泄露到子进程
  if (options?.isExternalCli && options?.authHeaders) {
    for (const key of Object.keys(options.authHeaders)) {
      delete env[key];
    }
  }

  // info 10. 路径扩展（保留现有的 PATH 环境变量）
  const existingPath = env.PATH || process.env.PATH || '';
  const additionalPaths = [
    '/usr/local/bin',
    '/opt/homebrew/bin',
    '/home/linuxbrew/.linuxbrew/bin',
  ];
  if (additionalPaths.length > 0 && existingPath) {
    env.PATH = [...additionalPaths, existingPath].join(':');
  } else if (additionalPaths.length > 0) {
    env.PATH = additionalPaths.join(':');
  }

  return env;
}
