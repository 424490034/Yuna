// info 登录 shell 环境读取（进程内单例缓存 + 并发去重）
// info GUI 启动的进程不继承 shell rc 导出的变量，需经登录 shell 才能取到用户真实环境
// info 独立成模块：CLI 配置写盘等轻量路径不应引入 MCP 子系统的依赖链

import { execFile, spawn } from 'node:child_process';
import path from 'node:path';

// info 平台判定（macOS 默认登录 shell 为 zsh，其余 Unix 为 bash）
const isMac = process.platform === 'darwin';

// info shell 环境缓存 TTL（登录 shell 探测较重：Unix 最多 15s，低频兜底即可）
const SHELL_ENV_TTL_MS = 5 * 60_000;

// info 登录 shell 探测超时
const SHELL_ENV_TIMEOUT_MS = 15_000;

// info shell 环境输出上限（防异常输出撑爆内存）
const MAX_SHELL_ENV_OUTPUT = 10240;

// info 注册表查询超时
const COMMAND_LOOKUP_TIMEOUT_MS = 3000;

// info shell 环境缓存（进程内单例）
let cachedShellEnv: Record<string, string> | null = null;

// info 缓存写入时间戳（TTL 兜底：显式刷新触发器全部失联时防止整会话使用过期环境）
let cachedShellEnvAt = 0;

// info 进行中的 shell 环境获取 promise（并发去重）
let inflightShellEnv: Promise<Record<string, string>> | null = null;

/** 复制 process.env 为普通对象 */
function getProcessEnvCopy(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of Object.keys(process.env)) {
    const val = process.env[key];
    if (val !== undefined) env[key] = val;
  }
  return env;
}

/** 启动登录 shell 解析环境变量（Unix 专用） */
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

/** 展开 Windows 环境变量引用（%VAR%，大小写不敏感） */
function expandWindowsEnvVars(value: string, env: Record<string, string>): string {
  return value.replace(/%([^%]+)%/g, (original, varName: string) => {
    const key = Object.keys(env).find((k) => k.toLowerCase() === varName.toLowerCase());
    return key ? env[key] : original;
  });
}

/** 读取注册表中 Path 值（基于内置 reg 命令，替代无法安装的原生依赖 registry-js） */
function readRegistryPathValue(hive: string, subkey: string): Promise<string | null> {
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

/** 从 Windows 注册表重读系统+用户 PATH（含 %VAR% 展开） */
async function readWindowsRegistryPath(env: Record<string, string>): Promise<string | null> {
  try {
    const systemPath = await readRegistryPathValue(
      'HKLM',
      'SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
    );
    const userPath = await readRegistryPathValue('HKCU', 'Environment');
    if (!systemPath && !userPath) return null;
    return expandWindowsEnvVars([systemPath, userPath].filter(Boolean).join(';'), env);
  } catch {
    // info 注册表读取失败时返回 null，由调用方回退 process.env
    return null;
  }
}

/** 实际获取 shell 环境（带失败回退） */
async function fetchShellEnv(): Promise<Record<string, string>> {
  try {
    if (process.platform === 'win32') {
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
  } catch {
    // info 获取失败时回退 process.env（GUI 启动快照），不阻断调用方
    return getProcessEnvCopy();
  }
}

/**
 * 获取登录 shell 环境变量（带缓存与并发去重）。
 * 返回浅拷贝，调用方可安全修改。
 */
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

/** 强制刷新登录 shell 环境（缓存失效） */
export async function refreshShellEnv(): Promise<Record<string, string>> {
  cachedShellEnv = null;
  cachedShellEnvAt = 0;
  return getShellEnv();
}

/** 清空登录 shell 环境缓存 */
export function clearShellEnvCache(): void {
  cachedShellEnv = null;
  cachedShellEnvAt = 0;
  inflightShellEnv = null;
}

// info 合法命令名正则（防命令注入）
const VALID_COMMAND_NAME_REGEX = /^[a-zA-Z0-9_][a-zA-Z0-9_-]{0,127}$/;

// info 命令查找输出上限
const MAX_OUTPUT_SIZE = 10240;

/** 取取消原因；无原因时构造 AbortError */
function resolveAbortReason(signal: AbortSignal): unknown {
  if (signal.reason !== undefined) return signal.reason;
  const error = new Error('命令查找已取消');
  error.name = 'AbortError';
  return error;
}

/**
 * 在 shell 环境中查找命令路径。
 * Windows 用 where，Unix 用 command -v；仅接受绝对路径结果（排除别名/函数/内建）。
 * 传入 signal 时取消会立即结束查找并终止查找子进程。
 */
export async function findCommandInShellEnv(
  command: string,
  env: Record<string, string>,
  signal?: AbortSignal,
): Promise<string | null> {
  if (!VALID_COMMAND_NAME_REGEX.test(command)) {
    return null;
  }
  // info 已取消时直接拒绝，避免启动 where/sh 子进程
  if (signal?.aborted) {
    throw resolveAbortReason(signal);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const child =
      process.platform === 'win32'
        ? spawn('where', [command], { env, stdio: ['ignore', 'pipe', 'pipe'] })
        : spawn('/bin/sh', ['-c', 'command -v "$1"', '--', command], {
            env,
            stdio: ['ignore', 'pipe', 'pipe'],
          });

    /** 终止查找子进程 */
    const killChild = (): void => {
      try {
        child.kill('SIGKILL');
      } catch {
        // info 进程已退出，忽略
      }
    };

    /** 清理计时器与取消监听 */
    const cleanup = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    };

    /** 正常结算为查找结果 */
    const safeResolve = (value: string | null): void => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(value);
    };

    /** 取消结算为拒绝 */
    const safeReject = (error: unknown): void => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    /** 取消回调：先终止查找进程再拒绝 */
    const onAbort = (): void => {
      killChild();
      safeReject(signal ? resolveAbortReason(signal) : new Error('命令查找已取消'));
    };

    let output = '';
    const timer = setTimeout(() => {
      killChild();
      safeResolve(null);
    }, COMMAND_LOOKUP_TIMEOUT_MS);

    // info 启动与注册监听之间的取消竞态：立即收口
    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    child.stdout.on('data', (d) => {
      if (output.length < MAX_OUTPUT_SIZE) output += d.toString();
    });
    child.on('close', (code) => {
      if (code !== 0 || !output.trim()) {
        safeResolve(null);
        return;
      }
      if (process.platform === 'win32') {
        const paths = output.trim().split(/\r?\n/);
        // info 接受 .exe 优先，其次 .cmd/.bat（SDK StdioClientTransport 内部用 cross-spawn，可执行批处理）
        // info .ps1 无法直接 spawn，不纳入候选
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
      safeResolve(null);
    });
  });
}
