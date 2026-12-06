// info MCP Transport 构建器
// info 根据配置创建 MCP SDK Transport 实例
// info 支持传输层自动降级、Shell 环境解析、捆绑二进制回退、敏感信息脱敏、OAuth 辅助

import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { SSEClientTransport, SseError } from '@modelcontextprotocol/sdk/client/sse.js';
import {
  StreamableHTTPClientTransport,
  StreamableHTTPError,
} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js';
import fs from 'node:fs';
import path from 'node:path';
import { aiLogger } from '../../../logger';
import { BuiltinMcpRegistry } from '../builtins/registry';
import type { McpServerConfig, McpTransportType } from '../types';
import { createConfiguredMcpFetch } from '../mcpRemoteFetchCore';

// info 平台判断
const isWin = process.platform === 'win32';

// info 敏感字段集合(日志脱敏用)
const SENSITIVE_KEYS = [
  'authorization',
  'Authorization',
  'apiKey',
  'api_key',
  'apikey',
  'token',
  'access_token',
];

// info 字符串截断阈值
const MAX_STRING = 300;

// info 递归脱敏：遮蔽敏感字段、截断长字符串、检测循环引用
function redactValue(input: unknown, seen: WeakSet<object>): unknown {
  if (input == null) return input;
  if (typeof input === 'string') {
    return input.length > MAX_STRING
      ? `${input.slice(0, MAX_STRING)}…<${input.length - MAX_STRING} more>`
      : input;
  }
  if (typeof input !== 'object') return input;
  if (seen.has(input as object)) return '[Circular]';
  seen.add(input as object);
  if (Array.isArray(input)) {
    return input.map((v) => redactValue(v, seen));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    out[k] = SENSITIVE_KEYS.includes(k) ? '<redacted>' : redactValue(v, seen);
  }
  return out;
}

// info 脱敏函数：递归处理对象，遮蔽 authorization/apiKey/token 等敏感字段
export function redactSensitive<T>(input: T): T {
  return redactValue(input, new WeakSet()) as T;
}

// info 传输层降级：返回传输候选列表，用户配置类型优先，备选在后
// info 仅对基于 URL 的传输(sse/streamableHttp)提供降级，stdio/inMemory 返回 null
export function getTransportCandidates(
  config: McpServerConfig,
): McpTransportType[] | null {
  if (!config.baseUrl) return null;
  if (config.transport === 'sse') return ['sse', 'streamableHttp'];
  if (config.transport === 'streamableHttp') return ['streamableHttp', 'sse'];
  return null;
}

// info 文案中的 HTTP 状态码（仅提取 3 位状态码，避免误匹配长数字）
const HTTP_STATUS_TEXT_PATTERN = /\bHTTP\s+(\d{3})\b/i;

// info 从错误文案解析 HTTP 状态码（无匹配返回 null）
function parseHttpStatusFromMessage(error: unknown): number | null {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const match = HTTP_STATUS_TEXT_PATTERN.exec(message);
  return match ? Number(match[1]) : null;
}

// info 判断错误是否可降级：仅传输层协议错误(405/404)才回退
// info 排除 401/403(认证错误)和 5xx(服务端错误)，避免掩盖真实问题
// info SDK 以文案抛出状态时按文本回退解析
export function isTransportFallbackError(error: unknown): boolean {
  if (error instanceof SseError) return error.code === 405;
  if (error instanceof StreamableHTTPError) {
    return error.code === 405 || error.code === 404;
  }
  const status = parseHttpStatusFromMessage(error);
  return status === 405 || status === 404;
}

// info shell 环境与命令查找已抽到独立模块（src/main/utils/shellEnv.ts）：
// info CLI 配置写盘等轻量路径不应引入 MCP 子系统的依赖链
// info 此处重导出以保持既有引用路径不变
import {
  clearShellEnvCache,
  findCommandInShellEnv,
  getShellEnv,
  refreshShellEnv,
} from '../../../shellEnv';

export {
  getShellEnv,
  refreshShellEnv,
  clearShellEnvCache,
  findCommandInShellEnv,
};

// info 二进制搜索目录提供者(可注入，测试用)
let binarySearchDirsProvider: () => string[] = getDefaultBinarySearchDirs;

// info 默认二进制搜索目录
// info 优先读取环境变量，其次返回空数组(生产环境由调用方注入)
function getDefaultBinarySearchDirs(): string[] {
  const envDir = process.env.YUAN_MCP_BIN_DIR;
  if (envDir) return [envDir];
  return [];
}

// info 注入二进制搜索目录提供者(测试或生产初始化用)
export function setBinarySearchDirsProvider(
  provider: (() => string[]) | null,
): void {
  binarySearchDirsProvider = provider ?? getDefaultBinarySearchDirs;
}

// info 获取二进制可执行文件名(Windows 自动加 .exe)
export function getBinaryName(name: string): string {
  return isWin ? `${name}.exe` : name;
}

// info 获取捆绑二进制路径
// info name 省略时返回首个搜索目录；找到返回完整路径，找不到返回原名
export async function getBinaryPath(name?: string): Promise<string> {
  const searchDirs = binarySearchDirsProvider();
  if (!name) {
    return searchDirs[0] || '';
  }
  const binaryName = getBinaryName(name);
  for (const dir of searchDirs) {
    const candidate = path.join(dir, binaryName);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return binaryName;
}

// info 检查捆绑二进制是否存在
export async function isBinaryExists(name: string): Promise<boolean> {
  const cmd = await getBinaryPath(name);
  return fs.existsSync(cmd);
}

// info stdio 构建选项(支持依赖注入用于测试)
export interface BuildStdioOptions {
  // info 预解析的 shell 环境(省略时内部调用 getShellEnv)
  shellEnv?: Record<string, string>;
  // info 命令查找函数(省略时用 findCommandInShellEnv)
  findCommand?: (
    cmd: string,
    env: Record<string, string>,
  ) => Promise<string | null>;
  // info 二进制存在检查(省略时用 isBinaryExists)
  binaryExists?: (name: string) => Promise<boolean>;
  // info 二进制路径获取(省略时用 getBinaryPath)
  binaryPath?: (name: string) => Promise<string>;
  // info 建连取消信号：贯穿 Shell 环境解析与命令查找（Windows PATH 解析可能较慢）
  signal?: AbortSignal;
}

// info 取消检查：已中止时抛出 AbortError，阻止在途建连继续构造 transport
function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const reason = signal.reason;
  if (reason instanceof Error) throw reason;
  const error = new Error('MCP 传输建连已取消');
  error.name = 'AbortError';
  throw error;
}

// info 构建 stdio Transport
// info 集成 Shell 环境解析、命令查找、捆绑二进制回退
export async function buildStdioTransport(
  config: McpServerConfig,
  options: BuildStdioOptions = {},
): Promise<Transport> {
  const { signal } = options;
  const command = config.command || 'npx';
  const args = [...(config.args || [])];
  // info 默认命令查找透传取消信号：中止在途 where/sh 子进程
  const findCmd =
    options.findCommand ??
    ((cmd: string, env: Record<string, string>) =>
      findCommandInShellEnv(cmd, env, signal));
  const binExists = options.binaryExists ?? isBinaryExists;
  const binPath = options.binaryPath ?? getBinaryPath;

  // info 建连前先检查取消，避免已中止的连接继续解析 Shell/PATH
  throwIfAborted(signal);

  // info 获取登录 shell 环境(用于命令定位与子进程 env)
  const loginShellEnv = options.shellEnv ?? (await getShellEnv());
  throwIfAborted(signal);

  // info 连接专用 env(不修改 config.env，避免缓存 key 漂移)
  const connectEnv: Record<string, string> = { ...config.env };

  let effectiveCommand = command;

  if (command === 'npx') {
    // info 优先在 shell 环境中查找系统 npx
    const npxPath = await findCmd('npx', loginShellEnv);
    throwIfAborted(signal);
    if (npxPath) {
      effectiveCommand = npxPath;
      aiLogger.debug(`[McpTransport] 使用系统 npx: ${npxPath}`);
    } else {
      // info 系统无 npx，回退到捆绑 bun
      aiLogger.debug(`[McpTransport] 系统未找到 npx，尝试捆绑 bun`);
      if (await binExists('bun')) {
        throwIfAborted(signal);
        effectiveCommand = await binPath('bun');
        throwIfAborted(signal);
        aiLogger.info(`[McpTransport] 回退到捆绑 bun: ${effectiveCommand}`);
        // info 转换 args 为 bun x -y 格式
        if (args.length > 0) {
          if (!args.includes('-y')) args.unshift('-y');
          if (!args.includes('x')) args.unshift('x');
        }
      } else {
        throw new Error(
          'PATH 中未找到 npx 且无可用捆绑 bun。请安装 Node.js(npx) 或运行 MCP 依赖安装器',
        );
      }
    }
  } else if (command === 'uvx' || command === 'uv') {
    // info 优先在 shell 环境中查找系统 uvx/uv
    const uvPath = await findCmd(command, loginShellEnv);
    throwIfAborted(signal);
    if (uvPath) {
      effectiveCommand = uvPath;
      aiLogger.debug(`[McpTransport] 使用系统 ${command}: ${uvPath}`);
    } else {
      // info 系统无 uvx/uv，回退到捆绑版本
      aiLogger.debug(`[McpTransport] 系统未找到 ${command}，尝试捆绑版本`);
      if (await binExists(command)) {
        throwIfAborted(signal);
        effectiveCommand = await binPath(command);
        throwIfAborted(signal);
        aiLogger.info(`[McpTransport] 回退到捆绑 ${command}: ${effectiveCommand}`);
      } else {
        throw new Error(
          `PATH 中未找到 ${command} 且无可用捆绑版本。请安装 uv 或运行 MCP 依赖安装器`,
        );
      }
    }
  }

  // info 构造前最终检查：取消后不再启动子进程
  throwIfAborted(signal);

  // info Windows 上 SDK StdioClientTransport 用裸 spawn + shell:false，Node ≥22 对 .cmd/.bat
  // info 直接抛 EINVAL（CVE-2024-27980 安全限制）——这里包装为 cmd.exe /c 启动；
  // info 用户自配的 .cmd 命令同样受益；POSIX 或非脚本命令不受影响
  if (
    isWin &&
    /\.(cmd|bat)$/i.test(effectiveCommand)
  ) {
    args.unshift('/c', effectiveCommand);
    effectiveCommand = process.env.Comspec || 'cmd.exe';
    aiLogger.debug(`[McpTransport] wrap cmd.exe /c for script command: ${args[1] ?? ''}`);
  }

  // info 剥离宿主进程注入的 npm registry/代理变量（值与 process.env 相同视为注入）：
  // info stdio server 的 npx/uvx 子进程应走用户真实 npm 配置；宿主启动命令行注入的
  // info dev 夹具 registry（如 NPM_CONFIG_REGISTRY 指向本地假源）会让 npx 404 失败。
  // info 用户在 server env 显式配置的同名变量位于 connectEnv，合并时优先级更高不受影响。
  const NPM_INJECTED_ENV_KEYS = [
    'npm_config_registry',
    'NPM_CONFIG_REGISTRY',
    'npm_config_proxy',
    'npm_config_https_proxy',
    'NPM_CONFIG_PROXY',
    'NPM_CONFIG_HTTPS_PROXY',
    'npm_config_userconfig',
  ];
  const sanitizedShellEnv: Record<string, string> = { ...loginShellEnv };
  for (const key of NPM_INJECTED_ENV_KEYS) {
    if (sanitizedShellEnv[key] !== undefined && sanitizedShellEnv[key] === process.env[key]) {
      delete sanitizedShellEnv[key];
    }
  }

  // info 合并 shell 环境、连接 env 与 process.env；
  // info win32 补 PYTHONUTF8=1 兜底（防 Python 系 server 以 GBK
  // 输出 JSON-RPC 导致解析乱码；用户显式配置时不覆盖）
  const env: Record<string, string> = {
    ...sanitizedShellEnv,
    ...connectEnv,
    ...(process.platform === 'win32' && !connectEnv.PYTHONUTF8
      ? { PYTHONUTF8: '1' }
      : {}),
  };

  aiLogger.debug(`[McpTransport] 启动 stdio server`, {
    command: effectiveCommand,
    args,
  });

  return makeStdioTransportTolerant(
    new StdioClientTransport({
      command: effectiveCommand,
      args,
      env,
      stderr: 'pipe',
    }),
  );
}

// info 容忍非 JSON stdout 行：部分 server 启动时打印 banner/日志到 stdout，
// info SDK 默认 ReadBuffer 解析失败会触发 transport error；此处丢弃坏行继续读后续 JSON-RPC
type TolerantStdioTransport = {
  /** SDK 内部行缓冲（版本固定 1.29.x，字段运行时可用） */
  _readBuffer: { readMessage(): unknown };
  /** SDK 内部消息泵（stdout data handler 动态调用实例属性） */
  processReadBuffer: () => void;
  /** 消息回调 */
  onmessage?: (message: unknown) => void;
  /** 错误回调（非 JSON 行之外的真实协议错误仍上报） */
  onerror?: (error: Error) => void;
};

/**
 * 给 stdio transport 安装容错消息泵。
 * @param transport SDK stdio transport 实例
 * @returns 同一实例（已替换 processReadBuffer）
 */
function makeStdioTransportTolerant(transport: StdioClientTransport): StdioClientTransport {
  const internal = transport as unknown as TolerantStdioTransport;
  internal.processReadBuffer = () => {
    for (;;) {
      try {
        const message = internal._readBuffer.readMessage();
        if (message === null) return;
        internal.onmessage?.(message);
      } catch (error) {
        // info 非 JSON 行（启动 banner/日志）已被 ReadBuffer 消费，忽略并继续读取下一行；
        // info 其余协议错误（JSON 合法但 schema 不符）仍上报，避免静默吞掉真实故障
        if (error instanceof SyntaxError) continue;
        internal.onerror?.(error instanceof Error ? error : new Error(String(error)));
        return;
      }
    }
  };
  return transport;
}

// info 构建 SSE Transport(可选 OAuth authProvider)
export async function buildSseTransport(
  config: McpServerConfig,
  authProvider?: OAuthClientProvider,
): Promise<Transport> {
  const url = new URL(config.baseUrl!);
  return new SSEClientTransport(url, {
    fetch: createConfiguredMcpFetch(config),
    authProvider,
  });
}

// info 构建 Streamable HTTP Transport(可选 OAuth authProvider)
export async function buildStreamableHttpTransport(
  config: McpServerConfig,
  authProvider?: OAuthClientProvider,
): Promise<Transport> {
  const url = new URL(config.baseUrl!);
  return new StreamableHTTPClientTransport(url, {
    fetch: createConfiguredMcpFetch(config),
    authProvider,
  });
}

// info 构建 inMemory Transport(进程内内置 server)
// info transport 已由 BuiltinMcpRegistry 在启动时预创建，此处按 builtinId 注入 client 侧 transport
function buildInMemoryTransport(config: McpServerConfig): Transport {
  const builtinId = config.builtinId;
  if (!builtinId) {
    throw new Error('inMemory 传输缺失 builtinId');
  }
  return BuiltinMcpRegistry.getClientTransport(builtinId);
}

// info 创建 transport 的入参
export interface CreateTransportOptions {
  // info server 配置
  config: McpServerConfig;
  // info 传输层降级重试时的类型覆盖
  typeOverride?: McpTransportType;
  // info 远程 transport 的 OAuth provider
  authProvider?: OAuthClientProvider;
  // info 建连取消信号（stdio 建连与 Windows PATH 解析可中断）
  signal?: AbortSignal;
}

// info 根据配置创建对应的 Transport
// info typeOverride 用于传输层降级重试时覆盖配置类型
// info authProvider 透传：远程 transport（sse/streamableHttp）挂 provider 后 SDK 在 401 时
// info 自动用缓存 token/refresh_token 刷新（会话中凭据自愈，无需用户交互）
export async function createTransport(
  options: CreateTransportOptions,
): Promise<Transport> {
  const { config, typeOverride, authProvider, signal } = options;
  throwIfAborted(signal);
  const type = typeOverride ?? config.transport;
  switch (type) {
    case 'stdio':
      return buildStdioTransport(config, { signal });
    case 'sse':
      return buildSseTransport(config, authProvider);
    case 'streamableHttp':
      return buildStreamableHttpTransport(config, authProvider);
    case 'inMemory':
      return buildInMemoryTransport(config);
    default:
      throw new Error(`不支持的传输类型: ${type}`);
  }
}

// info 在传输候选列表上执行降级重试
// info candidates 为 null 时仅尝试一次(用 undefined 表示用 config 默认类型)
// info shouldFallback 返回 true 才会切换到下一个候选
export async function runTransportFallback<T>(
  candidates: readonly McpTransportType[] | null,
  attempt: (type: McpTransportType | undefined) => Promise<T>,
  shouldFallback: (error: unknown) => boolean,
): Promise<T> {
  if (!candidates || candidates.length === 0) {
    return attempt(undefined);
  }
  let lastError: unknown;
  for (let i = 0; i < candidates.length; i++) {
    try {
      return await attempt(candidates[i]);
    } catch (err) {
      lastError = err;
      // info 不可降级或已是最后一个候选，直接抛出
      if (!shouldFallback(err) || i === candidates.length - 1) {
        throw err;
      }
      aiLogger.warn(
        `[McpTransport] 传输 '${candidates[i]}' 失败，降级到 '${candidates[i + 1]}'`,
        { error: redactSensitive(err) },
      );
    }
  }
  throw lastError;
}

// info OAuth 回调超时(5 分钟)
export const OAUTH_CALLBACK_TIMEOUT_MS = 300_000;

// info 完成 OAuth 认证：调用 transport.finishAuth 交换令牌
// info transport 不支持 finishAuth 时抛错
export async function finishAuth(
  transport: Transport,
  authCode: string,
): Promise<void> {
  const t = transport as Transport & {
    finishAuth?(code: string): Promise<void>;
  };
  if (typeof t.finishAuth !== 'function') {
    throw new Error('当前 transport 不支持 OAuth finishAuth');
  }
  await t.finishAuth(authCode);
}
