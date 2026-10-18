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
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { aiLogger } from '../../../logger';
import { BuiltinMcpRegistry } from '../builtins/registry';
import type { McpServerConfig, McpTransportType } from '../types';

// info 平台判断
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';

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

// info 判断错误是否可降级：仅传输层协议错误(405/404)才回退
// info 排除 401/403(认证错误)和 5xx(服务端错误)，避免掩盖真实问题
export function isTransportFallbackError(error: unknown): boolean {
  if (error instanceof SseError) return error.code === 405;
  if (error instanceof StreamableHTTPError) {
    return error.code === 405 || error.code === 404;
  }
  return false;
}

// info Shell 环境获取超时(ms)
const SHELL_ENV_TIMEOUT_MS = 15_000;

// info Shell 环境输出最大长度(防无界内存占用)
const MAX_SHELL_ENV_OUTPUT = 2 * 1024 * 1024;

// info 命令查找超时(ms)
const COMMAND_LOOKUP_TIMEOUT_MS = 5_000;

// info 命令查找输出最大长度(防缓冲区溢出)
const MAX_OUTPUT_SIZE = 10240;

// info 合法命令名正则(防命令注入)
const VALID_COMMAND_NAME_REGEX = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,127}$/;

// info shell 环境缓存(进程内单例)
let cachedShellEnv: Record<string, string> | null = null;

// info 缓存写入时间戳（TTL 兜底：显式刷新触发器全部失联时防止整会话使用过期环境）
let cachedShellEnvAt = 0;

// info shell 环境缓存 TTL（登录 shell 探测较重：Unix 最多 15s，低频兜底即可）
const SHELL_ENV_TTL_MS = 5 * 60_000;

// info 进行中的 shell 环境获取 promise(并发去重)
let inflightShellEnv: Promise<Record<string, string>> | null = null;

// info 复制 process.env 为普通对象
function getProcessEnvCopy(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const val = process.env[key];
    if (val !== undefined) env[key] = val;
  }
  return env;
}

// info 启动登录 shell 解析环境变量(Unix 专用)
function getLoginShellEnvironment(): Promise<Record<string, string>> {
  return new Promise((resolve, reject) => {
    const home = process.env.HOME || process.env.USERPROFILE;
    if (!home) {
      reject(new Error('无法确定用户主目录'));
      return;
    }
    let shellPath = process.env.SHELL;
    if (!shellPath) {
      shellPath = isMac ? '/bin/zsh' : '/bin/bash';
    }
    const args = ['-ilc', 'env'];
    const child = spawn(shellPath, args, {
      cwd: home,
      // info 独立进程组，超时可按组强杀 shell 及其子进程
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false,
    });
    let output = '';
    let errorOutput = '';
    let settled = false;
    const append = (acc: string, chunk: Buffer): string => {
      if (acc.length >= MAX_SHELL_ENV_OUTPUT) return acc;
      return (acc + chunk.toString()).slice(0, MAX_SHELL_ENV_OUTPUT);
    };
    const killTree = (): void => {
      if (!child.pid) return;
      if (process.platform === 'win32') {
        try {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
          return;
        } catch {
          // 回退到直接 kill
        }
      } else {
        try {
          process.kill(-child.pid, 'SIGKILL');
          return;
        } catch {
          // 进程组不存在，回退到直接 kill
        }
      }
      try {
        child.kill('SIGKILL');
      } catch {
        // 进程已退出，忽略
      }
    };
    const timer = setTimeout(() => {
      killTree();
      if (!settled) {
        settled = true;
        reject(new Error(`shell 环境获取超时(${SHELL_ENV_TIMEOUT_MS}ms)`));
      }
    }, SHELL_ENV_TIMEOUT_MS);
    child.stdout.on('data', (d) => {
      output = append(output, d);
    });
    child.stderr.on('data', (d) => {
      errorOutput = append(errorOutput, d);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        reject(new Error(`启动 shell 失败: ${err.message}`));
      }
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (settled) return;
      if (code !== 0) {
        settled = true;
        reject(new Error(`shell 退出码 ${code}，stderr: ${errorOutput.trim()}`));
        return;
      }
      const env: Record<string, string> = {};
      for (const line of output.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const idx = trimmed.indexOf('=');
        if (idx > 0) {
          env[trimmed.substring(0, idx)] = trimmed.substring(idx + 1);
        }
      }
      settled = true;
      resolve(env);
    });
  });
}

// info 展开 Windows 环境变量引用（%VAR%，大小写不敏感）
function expandWindowsEnvVars(value: string, env: Record<string, string>): string {
  return value.replace(/%([^%]+)%/g, (original, varName: string) => {
    const key = Object.keys(env).find((k) => k.toLowerCase() === varName.toLowerCase());
    return key ? env[key] : original;
  });
}

// info 读取注册表中 Path 值（基于内置 reg 命令，替代无法安装的原生依赖 registry-js）
// info reg query 输出形如 `    Path    REG_EXPAND_SZ    C:\...`，值名大小写不敏感
async function readRegistryPathValue(hive: string, subkey: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(
      'reg',
      ['query', `${hive}\\${subkey}`, '/v', 'Path'],
      { windowsHide: true, timeout: COMMAND_LOOKUP_TIMEOUT_MS },
      (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        const line = stdout
          .split(/\r?\n/)
          .map((item) => item.trim())
          .find((item) => /^Path\s+REG_(?:SZ|EXPAND_SZ)\s+\S/.test(item));
        resolve(line ? line.replace(/^Path\s+REG_(?:SZ|EXPAND_SZ)\s+/, '') : null);
      },
    );
  });
}

// info 从 Windows 注册表重读系统+用户 PATH（含 %VAR% 展开）
// info process.env 的 PATH 是 GUI 启动时快照，不含之后新增安装目录
// info 注册表读取失败时返回 null，由调用方回退 process.env
async function readWindowsRegistryPath(env: Record<string, string>): Promise<string | null> {
  try {
    const systemPath = await readRegistryPathValue(
      'HKLM',
      'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
    );
    const userPath = await readRegistryPathValue('HKCU', 'Environment');
    if (!systemPath && !userPath) return null;
    return expandWindowsEnvVars([systemPath, userPath].filter(Boolean).join(';'), env);
  } catch (err) {
    aiLogger.warn(`[McpTransport] 读取注册表 PATH 失败: ${String(err)}`);
    return null;
  }
}

// info 实际获取 shell 环境(带失败回退)
async function fetchShellEnv(): Promise<Record<string, string>> {
  try {
    if (isWin) {
      // info Windows 从注册表重读 PATH（process.env 是启动时快照，不含新装目录）
      const env = getProcessEnvCopy();
      const registryPath = await readWindowsRegistryPath(env);
      if (registryPath) {
        const pathKeys = Object.keys(env).filter((k) => k.toLowerCase() === 'path');
        for (const key of pathKeys) env[key] = registryPath;
        if (pathKeys.length === 0) env.Path = registryPath;
      }
      return env;
    }
    return await getLoginShellEnvironment();
  } catch (err) {
    aiLogger.warn(`[McpTransport] 获取 shell 环境失败，回退 process.env: ${String(err)}`);
    return getProcessEnvCopy();
  }
}

// info 获取登录 shell 环境变量(带缓存与并发去重)
// info 返回浅拷贝，调用方可安全修改
export async function getShellEnv(): Promise<Record<string, string>> {
  if (cachedShellEnv && Date.now() - cachedShellEnvAt < SHELL_ENV_TTL_MS) {
    return { ...cachedShellEnv };
  }
  if (inflightShellEnv) return { ...(await inflightShellEnv) };
  inflightShellEnv = fetchShellEnv()
    .then((env) => {
      cachedShellEnv = env;
      cachedShellEnvAt = Date.now();
      return env;
    })
    .finally(() => {
      inflightShellEnv = null;
    });
  return { ...(await inflightShellEnv) };
}

// info 失效缓存并重新获取 shell 环境
export async function refreshShellEnv(): Promise<Record<string, string>> {
  cachedShellEnv = null;
  return getShellEnv();
}

// info 清空 shell 环境缓存(测试用)
export function clearShellEnvCache(): void {
  cachedShellEnv = null;
  inflightShellEnv = null;
}

// info 在 shell 环境中查找命令路径
// info Windows 用 where，Unix 用 command -v
// info 仅接受绝对路径结果(排除别名/函数/内建)
export async function findCommandInShellEnv(
  command: string,
  env: Record<string, string>,
): Promise<string | null> {
  if (!VALID_COMMAND_NAME_REGEX.test(command)) {
    aiLogger.warn(`[McpTransport] 非法命令名 '${command}'`);
    return null;
  }
  return new Promise((resolve) => {
    let resolved = false;
    const safeResolve = (v: string | null) => {
      if (resolved) return;
      resolved = true;
      resolve(v);
    };
    const child = isWin
      ? spawn('where', [command], { env, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn('/bin/sh', ['-c', 'command -v "$1"', '--', command], {
          env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
    let output = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      safeResolve(null);
    }, COMMAND_LOOKUP_TIMEOUT_MS);
    child.stdout.on('data', (d) => {
      if (output.length < MAX_OUTPUT_SIZE) output += d.toString();
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (resolved) return;
      if (code !== 0 || !output.trim()) {
        safeResolve(null);
        return;
      }
      if (isWin) {
        const paths = output.trim().split(/\r?\n/);
        // info 接受 .exe 优先,其次 .cmd/.bat(SDK StdioClientTransport 内部用 cross-spawn,可执行批处理)
        // info .ps1 无法直接 spawn,不纳入候选
        const exePath = paths.find((p) => p.toLowerCase().endsWith('.exe'));
        const scriptPath = paths.find((p) => {
          const lower = p.toLowerCase();
          return lower.endsWith('.cmd') || lower.endsWith('.bat');
        });
        safeResolve(exePath || scriptPath || null);
      } else {
        const cmdPath = output.trim().split('\n')[0];
        safeResolve(path.isAbsolute(cmdPath) ? cmdPath : null);
      }
    });
    child.on('error', () => {
      clearTimeout(timer);
      safeResolve(null);
    });
  });
}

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
}

// info 构建 stdio Transport
// info 集成 Shell 环境解析、命令查找、捆绑二进制回退
export async function buildStdioTransport(
  config: McpServerConfig,
  options: BuildStdioOptions = {},
): Promise<Transport> {
  const command = config.command || 'npx';
  const args = [...(config.args || [])];
  const findCmd = options.findCommand ?? findCommandInShellEnv;
  const binExists = options.binaryExists ?? isBinaryExists;
  const binPath = options.binaryPath ?? getBinaryPath;

  // info 获取登录 shell 环境(用于命令定位与子进程 env)
  const loginShellEnv = options.shellEnv ?? (await getShellEnv());

  // info 连接专用 env(不修改 config.env，避免缓存 key 漂移)
  const connectEnv: Record<string, string> = { ...config.env };

  let effectiveCommand = command;

  if (command === 'npx') {
    // info 优先在 shell 环境中查找系统 npx
    const npxPath = await findCmd('npx', loginShellEnv);
    if (npxPath) {
      effectiveCommand = npxPath;
      aiLogger.debug(`[McpTransport] 使用系统 npx: ${npxPath}`);
    } else {
      // info 系统无 npx，回退到捆绑 bun
      aiLogger.debug(`[McpTransport] 系统未找到 npx，尝试捆绑 bun`);
      if (await binExists('bun')) {
        effectiveCommand = await binPath('bun');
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
    if (uvPath) {
      effectiveCommand = uvPath;
      aiLogger.debug(`[McpTransport] 使用系统 ${command}: ${uvPath}`);
    } else {
      // info 系统无 uvx/uv，回退到捆绑版本
      aiLogger.debug(`[McpTransport] 系统未找到 ${command}，尝试捆绑版本`);
      if (await binExists(command)) {
        effectiveCommand = await binPath(command);
        aiLogger.info(`[McpTransport] 回退到捆绑 ${command}: ${effectiveCommand}`);
      } else {
        throw new Error(
          `PATH 中未找到 ${command} 且无可用捆绑版本。请安装 uv 或运行 MCP 依赖安装器`,
        );
      }
    }
  }

  // info 合并 shell 环境、连接 env 与 process.env；
  // info win32 补 PYTHONUTF8=1 兜底（防 Python 系 server 以 GBK
  // 输出 JSON-RPC 导致解析乱码；用户显式配置时不覆盖）
  const env: Record<string, string> = {
    ...loginShellEnv,
    ...connectEnv,
    ...(process.platform === 'win32' && !connectEnv.PYTHONUTF8
      ? { PYTHONUTF8: '1' }
      : {}),
  };

  aiLogger.debug(`[McpTransport] 启动 stdio server`, {
    command: effectiveCommand,
    args,
  });

  return new StdioClientTransport({
    command: effectiveCommand,
    args,
    env,
    stderr: 'pipe',
  });
}

// info 构建 SSE Transport(可选 OAuth authProvider)
export async function buildSseTransport(
  config: McpServerConfig,
  authProvider?: OAuthClientProvider,
): Promise<Transport> {
  const url = new URL(config.baseUrl!);
  const headers = config.headers ? { ...config.headers } : undefined;
  return new SSEClientTransport(url, {
    requestInit: headers ? { headers } : undefined,
    authProvider,
  });
}

// info 构建 Streamable HTTP Transport(可选 OAuth authProvider)
export async function buildStreamableHttpTransport(
  config: McpServerConfig,
  authProvider?: OAuthClientProvider,
): Promise<Transport> {
  const url = new URL(config.baseUrl!);
  const headers = config.headers ? { ...config.headers } : undefined;
  return new StreamableHTTPClientTransport(url, {
    requestInit: headers ? { headers } : undefined,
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

// info 根据配置创建对应的 Transport
// info typeOverride 用于传输层降级重试时覆盖配置类型
// info authProvider 透传：远程 transport（sse/streamableHttp）挂 provider 后 SDK 在 401 时
// info 自动用缓存 token/refresh_token 刷新（会话中凭据自愈，无需用户交互）
export async function createTransport(
  config: McpServerConfig,
  typeOverride?: McpTransportType,
  authProvider?: OAuthClientProvider,
): Promise<Transport> {
  const type = typeOverride ?? config.transport;
  switch (type) {
    case 'stdio':
      return buildStdioTransport(config);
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
