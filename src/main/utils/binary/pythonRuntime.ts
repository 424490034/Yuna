// info pythonRuntime — 托管 Python 解释器供给模块
// info mise 的 pipx 后端通过 uv 安装 Python 包，解释器由 UV_PYTHON 环境变量指定；
// info mise 自装 Python 仅能从 GitHub releases 下载，中国区不可达，
// info 因此 Python 供给由本模块完成（bundled uv + npmmirror 镜像回退官方），mise 不感知 Python。
import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, isAbsolute, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { getBinaryName, getBundledBinDir } from './binaryResolver';
import {
  getRuntimeBinDir,
  getBinaryExecutionEnv,
  getBinaryIsolatedHomeEnv,
} from './binaryEnv';
import { isValidSemver } from './binarySemver';
import { isInChina } from '../aiRuntime/inference/regionUtils';

// info 日志前缀
const LOG_PREFIX = '[pythonRuntime]';

// info 默认托管 Python 版本（pipx 后端 RUNTIME_DEPENDENCIES 对应 python@3.12）
const DEFAULT_VERSION = '3.12.13';
// info 镜像源超时（5min）/ 官方源超时（10min）/ 本地查找超时（2min）
const MIRROR_TIMEOUT_MS = 5 * 60_000;
const OFFICIAL_TIMEOUT_MS = 10 * 60_000;
const FIND_TIMEOUT_MS = 120_000;
// info uv 镜像源：npmmirror 同步 python-build-standalone 发行结构，
// info uv 按 /{build-tag}/{archive} 追加路径并校验内置目录 checksums，可直接替换主机
const CHINA_PYTHON_MIRROR = 'https://registry.npmmirror.com/-/binary/python-build-standalone';

// promisify 化的 execFile
const execFileAsync = promisify(execFile);

// info 托管 Python 安装目录：~/.yuan-platform/bin/uv-python（与 mise installs 隔离）
function installDir(): string {
  return resolve(join(getRuntimeBinDir(), 'uv-python'));
}

/**
 * 构建 uv 子进程隔离环境（mise 隔离环境 + 隔离 HOME/XDG）
 */
function buildUvBaseEnv(): Record<string, string> {
  return {
    ...getBinaryExecutionEnv(),
    ...getBinaryIsolatedHomeEnv(),
  };
}

/**
 * 执行 bundled uv 命令
 * @param args - uv 子命令与参数
 * @param env - 子进程环境变量（含 UV_PYTHON_INSTALL_DIR 等）
 */
async function runUv(args: string[], env: Record<string, string>, timeoutMs: number): Promise<string> {
  const uvBin = join(getBundledBinDir(), getBinaryName('uv'));
  if (!existsSync(uvBin)) throw new Error('bundled uv 未就绪（resources/bin 缺失），请重新安装应用');
  const cwd = tmpdir();
  const { stdout } = await execFileAsync(uvBin, args, { cwd, env, timeout: timeoutMs });
  return stdout;
}

/**
 * 查找指定版本且可运行的已托管解释器；无可运行解释器返回 null
 * `uv python find` 为离线操作；再以 `--version` 子进程验证排除半写状态下载产物。
 * 仅采纳安装目录内的解释器，绝不回退系统 Python。
 */
async function findInstalled(version: string, env: Record<string, string>): Promise<string | null> {
  let pythonPath: string | undefined;
  try {
    const stdout = await runUv(
      ['python', 'find', version, '--managed-python', '--no-python-downloads', '--no-project', '--resolve-links'],
      env,
      FIND_TIMEOUT_MS,
    );
    pythonPath = stdout.trim().split(/\r?\n/)[0];
  } catch {
    return null;
  }
  if (!pythonPath || !isAbsolute(pythonPath) || !isPathWithin(env.UV_PYTHON_INSTALL_DIR, pythonPath)) return null;
  try {
    await execFileAsync(pythonPath, ['--version'], { cwd: tmpdir(), env, timeout: FIND_TIMEOUT_MS });
  } catch (error) {
    console.warn(`${LOG_PREFIX} 托管 Python 运行失败，视为无效`, {
      path: pythonPath,
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
  return pythonPath;
}

// info 判断候选路径是否位于根路径内（防符号链接越界与任意路径注入）
function isPathWithin(rootDir: string, candidatePath: string): boolean {
  if (!rootDir || !candidatePath) return false;
  const normalizedRoot = resolve(rootDir);
  const normalizedCandidate = resolve(candidatePath);
  if (normalizedCandidate === normalizedRoot) return false;
  const rootWithSep = normalizedRoot.endsWith('\\') || normalizedRoot.endsWith('/')
    ? normalizedRoot
    : `${normalizedRoot}\\`;
  return normalizedCandidate.startsWith(rootWithSep) ||
    normalizedCandidate.startsWith(`${normalizedRoot}/`);
}

/**
 * 提供托管 Python 解释器绝对路径（裸版本号如 3.12，非 mise spec），缺失时安装。
 * 中国区优先走 npmmirror 镜像，失败回退官方源。
 * @param requestedVersion - 请求的 Python 版本（如 '3.12'）
 * @throws 所有来源均失败时抛出错误，携带各来源错误摘要
 */
export async function provideManagedPython(requestedVersion: string): Promise<string> {
  const version = isValidSemver(requestedVersion)
    ? requestedVersion.replace(/^v/, '')
    : requestedVersion === '3.12'
      ? DEFAULT_VERSION
      : requestedVersion;
  const dir = installDir();
  const env = {
    ...buildUvBaseEnv(),
    UV_PYTHON_INSTALL_DIR: dir,
    UV_HTTP_TIMEOUT: '30',
    UV_HTTP_RETRIES: '2',
  };

  // 已有可用解释器直接复用（幂等，避免重复下载）
  const existing = await findInstalled(version, env);
  if (existing) return existing;

  await fsp.mkdir(dir, { recursive: true });
  // --reinstall 无条件执行：普通 install 在 uv 目录仍列出版本时可能空跑成功而不修复损坏安装
  const installArgs = [
    'python',
    'install',
    version,
    '--reinstall',
    '--install-dir',
    dir,
    '--no-bin',
    '--managed-python',
    '--no-config',
  ];
  const inChina = isInChina();
  const failures: string[] = [];

  if (inChina) {
    try {
      await runUv(installArgs, { ...env, UV_PYTHON_INSTALL_MIRROR: CHINA_PYTHON_MIRROR }, MIRROR_TIMEOUT_MS);
    } catch (error) {
      failures.push(`npmmirror: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  if (!inChina || failures.length > 0) {
    try {
      await runUv(installArgs, env, OFFICIAL_TIMEOUT_MS);
    } catch (error) {
      failures.push(`official: ${error instanceof Error ? error.message : String(error)}`);
      throw new Error(`Python ${version} 安装失败\n${failures.join('\n')}`);
    }
  }

  const installed = await findInstalled(version, env);
  if (!installed) throw new Error(`Python ${version} 安装后不可运行`);
  console.log(`${LOG_PREFIX} managed Python ${version} ready at ${installed}`);
  return installed;
}

// info 组装 pipx 后端安装子进程的 uv 相关环境（mise pipx shell-out 到 uv，仅识别 UV_* 变量）
export function buildPipxToolEnv(pythonPath: string): Record<string, string> {
  return {
    UV_PYTHON: pythonPath,
    UV_PYTHON_DOWNLOADS: 'never',
    UV_HTTP_TIMEOUT: '30',
    UV_HTTP_RETRIES: '2',
  };
}
