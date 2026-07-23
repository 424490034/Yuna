// info Claude Agent SDK 会话设置构建器
// info 负责将 Agent 配置转换为 SDK session settings 对象

import { type Options } from '@anthropic-ai/claude-agent-sdk';
import { type McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { realpathSync, existsSync, statSync } from 'fs';
import path from 'path';
import { aiLogger } from '../../../logger';
import { createSdkMcpServerInstance } from '../../mcp-bridge/createSdkMcpServerInstance';
import { buildPreToolUseHooks, buildToolPolicy, createCanUseToolCallback } from './agentTools';
import { toolApprovalRegistry } from './ToolApprovalRegistry';
import type { McpServerConfig } from '../../mcp/types';

const logger = aiLogger;

// info Anthropic 原生协议提供者标识（支持 Anthropic Messages API 直连）
const ANTHROPIC_NATIVE_PROTOCOLS = ['anthropic'];

// info 平台二进制扩展名映射
const PLATFORM_BINARY_EXTENSION = process.platform === 'win32' ? '.exe' : '';

// info Linux 平台 musl 优先包名后缀
const LINUX_MUSL_SUFFIX = '-musl';

// info 根据进程平台 + 架构解析 Claude Code 可执行文件路径
// info 遍历 optionalDependencies 中安装的平台二进制包，返回磁盘路径
// info Linux 优先尝试 musl 变体（适配 Alpine 等轻量发行版）
export function resolveClaudeExecutablePath(): string | undefined {
  // info 构建候选包名列表
  const candidates = buildPlatformPackageCandidates();

  for (const packageName of candidates) {
    try {
      // info 尝试解析包内 claude 可执行文件路径
      const binaryPath = resolveBinaryFromPackage(packageName);
      if (binaryPath) {
        logger.info(`[ClaudeCodeSettings] 解析到平台二进制: ${packageName} → ${binaryPath}`);
        return binaryPath;
      }
    } catch {
      // info 包未安装，继续尝试下一个候选
    }
  }

  // info 所有平台包都未找到，回退到 undefined（由 SDK 自行解析）
  logger.warn('[ClaudeCodeSettings] 未找到平台原生二进制，回退到 SDK 内置解析');
  return undefined;
}

// info 构建当前平台的候选二进制包名列表
function buildPlatformPackageCandidates(): string[] {
  const { platform, arch } = process;

  // info Linux 需要同时尝试 musl 和 glibc 两种变体
  if (platform === 'linux') {
    return [
      `@anthropic-ai/claude-agent-sdk-linux-${arch}${LINUX_MUSL_SUFFIX}`,
      `@anthropic-ai/claude-agent-sdk-linux-${arch}`,
    ];
  }

  // info macOS 和 Windows 直接使用 platform-arch 格式
  return [`@anthropic-ai/claude-agent-sdk-${platform}-${arch}`];
}

// info 从 npm 包中解析 claude 可执行文件路径
// info 支持 asar 解包路径转换（Electron 打包场景）
function resolveBinaryFromPackage(packageName: string): string | undefined {
  try {
  // info 使用 require.resolve 定位包目录
  const packageJsonPath = require.resolve(`${packageName}/package.json`);
  // info 推导包根目录
  const packageDir = packageJsonPath.replace(/package\.json$/, '');
  // info 拼接可执行文件路径
  const binaryPath = `${packageDir}claude${PLATFORM_BINARY_EXTENSION}`;

  // info 检查 asar 解包路径（Electron 打包后二进制在 app.asar.unpacked 中）
  const unpackedPath = binaryPath.replace('app.asar', 'app.asar.unpacked');
  return unpackedPath;
  } catch {
    return undefined;
  }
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
    model,
  } = override ?? {};

  // info 分支 1: external-cli — 用户已登录外部 CLI，使用 OAuth 凭据
  if (isExternalCli) {
    logger.info('[ClaudeCodeSettings] 路由决策: external-cli（使用外部 CLI 凭据）');
    return {
      routing: 'external-cli',
      model: model ?? overrideModel,
    };
  }

  // info 分支 2: gateway — 提供者不支持 Anthropic 原生协议
  if (protocol && !supportsAnthropicMessages(protocol)) {
    // info 网关地址优先使用手动覆盖
    const gatewayBaseUrl = overrideBaseUrl ?? baseUrl;
    const gatewayApiKey = overrideApiKey ?? apiKey;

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
    apiKey: apiKey ?? overrideApiKey,
    model: model ?? overrideModel,
  };
}

// info 全局 ApiGatewayService 单例实例
let apiGatewayServiceInstance: import('../../gateway/ApiGatewayService').ApiGatewayService | null = null;

// info 确保网关运行时已启动
// info 当路由决策为 gateway 时，调用此函数启动本地 ApiGateway HTTP 服务
// info 返回网关的 baseUrl 和 apiKey，注入到 SDK 环境变量
export async function resolveApiGatewayRuntime(): Promise<{ baseUrl: string; apiKey: string } | null> {
  // info 懒加载 ApiGatewayService，避免循环依赖
  if (!apiGatewayServiceInstance) {
    const { ApiGatewayService } = await import('../../gateway/ApiGatewayService');
    apiGatewayServiceInstance = new ApiGatewayService();
  }

  // info 确保网关已启动
  if (!apiGatewayServiceInstance.isRunning()) {
    logger.info('[ClaudeCodeSettings] 启动 ApiGateway 服务');
    await apiGatewayServiceInstance.start();
  }

  const host = apiGatewayServiceInstance.getHost();
  const port = apiGatewayServiceInstance.getPort();

  // info 网关 API Key（未配置 GATEWAY_API_KEY 时为空，网关中间件放行）
  const apiKey = process.env.GATEWAY_API_KEY ?? '';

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
// info 返回 canUseTool 回调、PreToolUse hooks 和 disallowedTools
export function buildToolPermissions(
  permissionMode: string,
  agentRules?: import('../../../ai/tools/_shared/approvalTypes').ToolPolicyRule[],
): Pick<Options, 'canUseTool' | 'hooks'> & { disallowedTools?: string[] } {
  // info 构建 ToolPolicySnapshot（含 agent 自定义规则）
  const policy = buildToolPolicy(permissionMode, agentRules);

  // info 创建 canUseTool 回调
  const canUseTool = createCanUseToolCallback(policy, toolApprovalRegistry);

  // info 构建 PreToolUse hooks 链（安全拦截层）
  const hooks = buildPreToolUseHooks(permissionMode);

  return {
    canUseTool: canUseTool as unknown as Options['canUseTool'],
    hooks: hooks as unknown as Options['hooks'],
  };
}

// info 受限环境变量黑名单
// info 这些键由会话运行时统一管理，禁止外部注入覆盖
// info CLAUDE_CODE_USE_BEDROCK / CLAUDE_CODE_USE_VERTEX 强制为 '0'，禁用云厂商后端路由
const BLOCKED_ENV_KEYS: ReadonlySet<string> = new Set<string>([
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
]);

// info 受限环境变量的安全默认值
// info 强制禁用 Bedrock / Vertex 后端，统一走 Anthropic API 或网关路由
const BLOCKED_ENV_DEFAULTS: Record<string, string> = {
  CLAUDE_CODE_USE_BEDROCK: '0',
  CLAUDE_CODE_USE_VERTEX: '0',
};

// info 生成 workspace 路径无效的用户友好错误消息
// info path 为问题路径，reason 为具体原因说明
export function workspacePathErrorMessage(filePath: string, reason: string): string {
  // info 拼接路径与原因，便于用户定位问题
  return `工作目录无效: ${filePath}（原因: ${reason}）`;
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
export function isPathWithinWorkspace(filePath: string, workspaceRoot: string): boolean {
  // info 解析 workspace 根的真实路径（处理 symlink）
  const resolvedRoot = resolveRealOrNearestExistingPath(path.resolve(workspaceRoot));
  // info 解析目标路径的真实路径（处理 symlink）
  const resolvedTarget = resolveRealOrNearestExistingPath(path.resolve(filePath));

  // info 计算目标相对于根的相对路径
  const relative = path.relative(resolvedRoot, resolvedTarget);

  // info 相对路径为空字符串表示目标即根；不以 '..' 开头且非绝对路径表示在根内
  if (!relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))) {
    return true;
  }

  // info 路径逃逸出 workspace 根
  return false;
}

// info 断言工作目录有效
// info 校验：非空、非根目录、路径存在
// info 无效时抛出 Error，阻止会话启动
export function assertSystemWorkspacePath(cwd: string): void {
  // info 空路径检查
  if (!cwd || !cwd.trim()) {
    throw new Error(workspacePathErrorMessage(cwd, '工作目录为空'));
  }

  // info 规范化路径用于后续判断
  const resolvedCwd = path.resolve(cwd);

  // info 根目录检查（不允许以系统根作为工作目录）
  const parentDir = path.dirname(resolvedCwd);
  if (parentDir === resolvedCwd) {
    throw new Error(workspacePathErrorMessage(cwd, '工作目录不能是文件系统根目录'));
  }

  // info 路径存在性检查
  if (!existsSync(resolvedCwd)) {
    throw new Error(workspacePathErrorMessage(cwd, '工作目录不存在'));
  }

  // info 必须为目录而非文件
  try {
    const cwdStat = statSync(resolvedCwd);
    if (!cwdStat.isDirectory()) {
      throw new Error(workspacePathErrorMessage(cwd, '工作目录路径指向的不是目录'));
    }
  } catch (error) {
    // info 已抛出的 Error 直接向上传播
    if (error instanceof Error && error.message.includes('工作目录')) {
      throw error;
    }
    // info stat 失败视为不可访问
    throw new Error(workspacePathErrorMessage(cwd, '工作目录无法访问'));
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
}> {
  const { cwd, routeFacts, mcpConfigs, permissionMode, systemPrompt, allowedTools, disallowedTools, model, extraEnv } = params;

  // info 工作目录安全断言：校验 cwd 非空、非根目录、路径存在
  // info 无效时直接抛出 Error，阻止会话启动
  assertSystemWorkspacePath(cwd);

  // info 构建环境变量
  const env: Record<string, string | undefined> = {
    ...process.env as Record<string, string | undefined>,
    ...extraEnv,
  };

  // info 模型路由环境变量
  // info gateway 路由：动态启动 ApiGateway 并获取网关地址
  if (routeFacts.routing === 'gateway') {
    const gatewayRuntime = await resolveApiGatewayRuntime();
    if (gatewayRuntime) {
      env.ANTHROPIC_BASE_URL = gatewayRuntime.baseUrl;
      env.ANTHROPIC_API_KEY = gatewayRuntime.apiKey;
    } else if (routeFacts.baseUrl) {
      // info 网关启动失败时，使用预设的 baseUrl 作为降级
      env.ANTHROPIC_BASE_URL = routeFacts.baseUrl;
    }
  } else {
    // info direct / external-cli 路由：使用 routeFacts 中的地址
    if (routeFacts.baseUrl) {
      env.ANTHROPIC_BASE_URL = routeFacts.baseUrl;
    }
    if (routeFacts.apiKey) {
      env.ANTHROPIC_API_KEY = routeFacts.apiKey;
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

  // info 应用受限环境变量黑名单安全默认值
  // info 遍历 BLOCKED_ENV_KEYS，强制覆盖为安全默认值，禁止外部注入
  for (const blockedKey of BLOCKED_ENV_KEYS) {
    const safeDefault = BLOCKED_ENV_DEFAULTS[blockedKey];
    if (safeDefault !== undefined) {
      // info 检测到外部注入的受限键时记录 warn 日志
      if (env[blockedKey] !== undefined && env[blockedKey] !== safeDefault) {
        logger.warn(
          `[ClaudeCodeSettings] 检测到受限环境变量被外部注入，已强制重置: ${blockedKey}`,
        );
      }
      // info 强制写入安全默认值
      env[blockedKey] = safeDefault;
    }
  }

  // info 构建 MCP 服务器
  const mcpServers = await buildMcpServers(mcpConfigs);

  // info 构建工具权限（含 PreToolUse hooks）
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
    hooks?: Options['hooks'];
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
    hooks: toolPermissions.hooks,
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