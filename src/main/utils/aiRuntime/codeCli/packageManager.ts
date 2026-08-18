// info 编码 CLI 安装/卸载/版本检测（mise 托管：隔离环境 ~/.yuan-platform/bin/mise）
// info 对齐原版：mise use -g <runtime> npm:<pkg>@<ver> + reshim，所有 CLI 经 mise 统一管理
// info 版本检测不再执行 <bin> --version，改为 mise ls --json 查询 active 版本（事实源为 mise installs）

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { tmpdir } from 'node:os';
import { existsSync } from 'node:fs';
import type { CodeCliToolPreset } from '../../../../shared/types/codeCli';
import {
  getMiseExecutablePath,
  getBinaryExecutionEnv,
  getMiseShimsDir,
  getMiseNodeExecutablePath,
  getMiseNodeBinDir,
  dedupePathSegments,
  MISE_NODE_VERSION,
} from '../../binary/binaryEnv';

// info 输出缓冲区上限（mise install 下载/编译日志可能远超默认 1MB）
const MAX_BUFFER = 16 * 1024 * 1024;

// info 安装/卸载超时（15min）：claude-code/codex 等大包 + runtime 首次下载常超 2min，
// info 对齐原版超时预算（install 15min），避免慢网络误杀
const INSTALL_TIMEOUT_MS = 900_000;
// info 查询类命令超时（mise ls / mise latest）
const QUERY_TIMEOUT_MS = 120_000;

// info mise 自动安装的 node runtime（npm backend 解释器，随首次安装一并下载）
// info 与内置绑定 node 同版本（binaryEnv.MISE_NODE_VERSION），平台内版本统一
const NODE_RUNTIME = `node@${MISE_NODE_VERSION}`;

/**
 * 默认 npm registry：用户显式配置优先；否则中国区默认 npmmirror（对齐 OnnxRuntimeBinaryService 判定）
 * info 透传给 mise 的 npm backend 与 node runtime 下载镜像
 */
function resolveNpmRegistry(): string | null {
  const configured = process.env.NPM_CONFIG_REGISTRY ?? process.env.npm_config_registry;
  if (configured) return configured;
  const locale = (process.env.LC_ALL ?? process.env.LANG ?? '').toLowerCase();
  const inChina = locale.startsWith('zh');
  return inChina ? 'https://registry.npmmirror.com' : null;
}

// info 超时后杀整个进程树：POSIX 通过 detached 进程组，Windows 用 taskkill /T，避免 mise 子进程残留成孤儿
function killProcessTree(child: ChildProcess): void {
  if (!child.pid) return;
  if (process.platform === 'win32') {
    try {
      // info 异步 error 事件（taskkill 缺失/启动失败）需显式监听，
      // info 否则成为未处理的 error 事件导致进程崩溃；超时场景尽力而为即可
      spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        windowsHide: true,
      }).on('error', () => undefined);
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
}

// info 追加输出并限制总长度，防止内存被无界撑爆
function appendOutput(acc: string, chunk: Buffer): string {
  if (acc.length >= MAX_BUFFER) return acc;
  return (acc + chunk.toString()).slice(0, MAX_BUFFER);
}

/**
 * 执行子进程（超时后杀整个进程树，返回 stdout）
 * 失败时以 stderr 摘要（或错误消息）抛出
 */
function runChild(
  file: string,
  args: string[],
  timeoutMs: number,
  env: Record<string, string | undefined>,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      shell: false,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
      // info cwd 固定 tmpdir：防止主进程工作目录下的项目级 mise.toml 被误读
      cwd: tmpdir(),
      env,
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    // info 超时兜底：超时后杀整个进程树并拒绝
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killProcessTree(child);
      reject(new Error(`mise 命令执行超时（${timeoutMs / 1000}s）`));
    }, timeoutMs);
    // info 统一结算：首个事件（错误/退出）到达时清理定时器并执行回调
    const settle = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout = appendOutput(stdout, chunk);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr = appendOutput(stderr, chunk);
    });
    child.on('error', (error) => {
      settle(() => reject(error));
    });
    child.on('close', (code) => {
      settle(() => {
        if (code !== 0) {
          const detail = stderr.trim() || `进程退出码: ${code ?? 'unknown'}`;
          reject(new Error(detail));
          return;
        }
        resolve(stdout);
      });
    });
  });
}

/**
 * 构造 mise 隔离执行环境
 * 保留进程基础环境（PATH/代理等），叠加 MISE_* 隔离目录与 npm/node 镜像变量；
 * PATH 前置 mise shims 目录，保证 shim 命中托管版本
 */
function buildMiseEnv(): Record<string, string | undefined> {
  const registry = resolveNpmRegistry();
  const shimsDir = getMiseShimsDir();
  const systemPath = process.env.PATH ?? '';
  return {
    ...process.env,
    ...getBinaryExecutionEnv(),
    // info 中国区 fallback：npm 走 npmmirror，node runtime 下载走 npmmirror 镜像
    ...(registry ? { NPM_CONFIG_REGISTRY: registry, npm_config_registry: registry } : {}),
    ...(registry?.includes('npmmirror') ? { NODEJS_ORG_MIRROR: 'https://npmmirror.com/mirrors/node' } : {}),
    PATH: [shimsDir, systemPath].filter(Boolean).join(process.platform === 'win32' ? ';' : ':'),
  };
}

/**
 * 执行 mise 命令（隔离环境 + 超时）
 * 返回 stdout；失败以 stderr 摘要抛出。mise 二进制未就绪时抛出可读错误
 * info opts.includePrerelease：启用预发布版本（MISE_PRERELEASES=1，对齐原版 DSH 安装）
 * info opts.shellOutNpm：npm 包以 shell-out 包装（MISE_NPM_SHELL_OUT=1 + MISE_NPM_PACKAGE_MANAGER=npm）
 * info opts.prependPath：将指定目录前置到 PATH（shell-out 场景注入 node runtime bin）
 */
async function runMise(
  args: string[],
  opts?: {
    timeoutMs?: number;
    includePrerelease?: boolean;
    shellOutNpm?: boolean;
    prependPath?: string;
  },
): Promise<string> {
  const miseBin = getMiseExecutablePath();
  if (!existsSync(miseBin)) {
    throw new Error('mise 运行时未就绪（bundled 二进制缺失），请重新安装应用');
  }
  let env = buildMiseEnv();
  if (opts?.includePrerelease || opts?.shellOutNpm || opts?.prependPath) {
    env = { ...env };
    if (opts.includePrerelease) env.MISE_PRERELEASES = '1';
    if (opts.shellOutNpm) {
      env.MISE_NPM_SHELL_OUT = '1';
      env.MISE_NPM_PACKAGE_MANAGER = 'npm';
    }
    if (opts.prependPath) {
      const separator = process.platform === 'win32' ? ';' : ':';
      env.PATH = dedupePathSegments(
        [opts.prependPath, ...(env.PATH ?? '').split(separator)].join(separator),
      );
    }
  }
  return runChild(miseBin, args, opts?.timeoutMs ?? QUERY_TIMEOUT_MS, env);
}

/**
 * 将 npm 包名转换为 mise npm backend 工具 spec（`name@version` → `npm:name@version`）
 * 无版本号时显式 `@latest`（对齐原版 requested 默认值）
 */
function toMiseToolSpec(pkgSpec: string): string {
  const hasVersion = /@\d/.test(pkgSpec);
  return hasVersion ? `npm:${pkgSpec}` : `npm:${pkgSpec}@latest`;
}

/**
 * 解析 mise ls --json 输出，返回 active 版本（无 active 时唯一 entry；空/异常返回 null）
 * 输出为 { backend: [{version, active?}] } 形式的映射，按 cherry 相同展平逻辑
 */
function parseInstalledVersion(stdout: string): string | null {
  try {
    const parsed = JSON.parse(stdout) as Record<string, Array<{ version?: string; active?: boolean }>>;
    const entries = Object.values(parsed).flat();
    const active = entries.find((entry) => entry.active);
    const target = active ?? (entries.length === 1 ? entries[0] : undefined);
    return target?.version ?? null;
  } catch {
    return null;
  }
}

/**
 * shell-out 安装前置：确保 node runtime 已安装并返回其 bin 目录
 * info MISE_NPM_SHELL_OUT=1 时 mise 生成的 npm shim 依赖 PATH 中可用的 node/npm，
 * info 故需先将 runtime 单独就绪（对齐原版 prepareNpmRuntime 的 prependPath 语义）
 */
async function ensureNodeRuntimeForShellOut(): Promise<string> {
  if (!existsSync(getMiseNodeExecutablePath())) {
    await runMise(['use', '-g', '--pin', NODE_RUNTIME], { timeoutMs: INSTALL_TIMEOUT_MS });
  }
  // info node/npm 同目录（win32 根目录，posix bin/），shell-out 包装器可同时解析两者
  return getMiseNodeBinDir();
}

/**
 * 安装/升级 npm 全局包（mise 托管）
 * pkg 支持 `name@version` 定向版本（未指定则 latest）
 * info 命令序列：mise use -g <runtime> npm:<pkg> + mise reshim（对齐原版安装配方）
 * info preset.misePrerelease：安装预发布版本（--minimum-release-age 0s + MISE_PRERELEASES=1）
 * info preset.miseNpmShellOut：npm 包以 shell-out 包装，node runtime 单独就绪并前置 PATH
 */
export async function installPackage(
  pkg: string,
  preset?: CodeCliToolPreset,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const toolSpec = toMiseToolSpec(pkg);
    const includePrerelease = preset?.misePrerelease ?? false;
    const shellOutNpm = preset?.miseNpmShellOut ?? false;
    const releaseAgeArgs = includePrerelease ? ['--minimum-release-age', '0s'] : [];
    // info shell-out 场景 runtime 不进 use 命令（与包分开处理），避免 npm 包装 shim 无法解析 node/npm
    const runtimeBin = shellOutNpm ? await ensureNodeRuntimeForShellOut() : undefined;
    await runMise(
      ['use', '-g', ...releaseAgeArgs, ...(shellOutNpm ? [] : [NODE_RUNTIME]), toolSpec],
      { timeoutMs: INSTALL_TIMEOUT_MS, includePrerelease, shellOutNpm, prependPath: runtimeBin },
    );
    await runMise(['reshim'], INSTALL_TIMEOUT_MS);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: getErrorMessage(error) };
  }
}

/**
 * 卸载 npm 全局包（mise 托管）
 * info 命令序列：mise unuse -g + mise uninstall --all + mise reshim（对齐原版清理）
 */
export async function uninstallPackage(pkg: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const toolSpec = `npm:${pkg}`;
    await runMise(['unuse', '-g', toolSpec], INSTALL_TIMEOUT_MS);
    await runMise(['uninstall', '--all', toolSpec], INSTALL_TIMEOUT_MS);
    await runMise(['reshim'], INSTALL_TIMEOUT_MS);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: getErrorMessage(error) };
  }
}

/**
 * 获取已安装 CLI 的当前版本（mise ls --json 查询 active entry）
 * 未安装/查询失败返回 null（作为磁盘事实源：ensureToolInstalled 据此判断是否触发安装）
 */
export async function getInstalledVersion(preset: CodeCliToolPreset): Promise<string | null> {
  try {
    const stdout = await runMise(['ls', '--json', `npm:${preset.packageName}`]);
    return parseInstalledVersion(stdout);
  } catch {
    return null;
  }
}

/**
 * 获取 npm 包最新版本（mise latest <tool>，120s 超时）
 * info preset.misePrerelease：查询含预发布版本（--minimum-release-age 0s + MISE_PRERELEASES=1）
 */
export async function getLatestVersion(pkg: string, preset?: CodeCliToolPreset): Promise<string | null> {
  try {
    const includePrerelease = preset?.misePrerelease ?? false;
    const releaseAgeArgs = includePrerelease ? ['--minimum-release-age', '0s'] : [];
    const stdout = await runMise(['latest', ...releaseAgeArgs, `npm:${pkg}`], { includePrerelease });
    const version = stdout.trim();
    return version || null;
  } catch {
    return null;
  }
}

/**
 * 从异常中提取可展示的错误消息
 */
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
