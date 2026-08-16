// info npm 全局安装/卸载/版本检测（基于内置 node + npm-cli.js）

import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { join } from 'node:path';
import type { CodeCliToolPreset } from '../../../../shared/types/codeCli';
import { getNodeExecutablePath, getNpmCliJsPath, getCliPrefixDir, getCliBinDir } from './bundledNode';

// info 输出缓冲区上限（npm install 进度日志可能远超默认 1MB）
const MAX_BUFFER = 16 * 1024 * 1024;

// info 超时后杀整个进程树：POSIX 通过 detached 进程组，Windows 用 taskkill /T，避免 npm 子进程残留成孤儿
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
function runChild(file: string, args: string[], timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    // info Windows 的 .cmd/.bat 包装脚本需经 shell 启动
    const shell = /\.(cmd|bat)$/i.test(file);
    const child = spawn(file, args, {
      shell,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    // info 超时兜底：超时后杀整个进程树并拒绝
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killProcessTree(child);
      reject(new Error(`命令执行超时（${timeoutMs / 1000}s）`));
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
 * 执行内置 npm-cli（超时 120s，返回 stdout）
 * 失败时以 stderr 摘要（或错误消息）抛出
 */
function runNpm(args: string[]): Promise<string> {
  return runChild(getNodeExecutablePath(), [getNpmCliJsPath(), ...args], 120_000);
}

/**
 * 直接执行外部可执行文件（超时 30s，返回 stdout）
 */
function runExecutable(binPath: string, args: string[]): Promise<string> {
  return runChild(binPath, args, 30_000);
}

/**
 * 从异常中提取可展示的错误消息
 */
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 安装 npm 全局包（安装到用户目录前缀）
 */
export async function installPackage(pkg: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await runNpm(['install', '-g', '--save-exact', '--prefix', getCliPrefixDir(), pkg]);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: getErrorMessage(error) };
  }
}

/**
 * 卸载 npm 全局包
 */
export async function uninstallPackage(pkg: string): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await runNpm(['uninstall', '-g', '--prefix', getCliPrefixDir(), pkg]);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: getErrorMessage(error) };
  }
}

/**
 * 获取已安装 CLI 的真实版本（执行 <bin>/<executable> --version 解析首行）
 * win32 使用 npm 生成的 .cmd 包装脚本
 */
export async function getInstalledVersion(preset: CodeCliToolPreset): Promise<string | null> {
  const binName = process.platform === 'win32' ? `${preset.executable}.cmd` : preset.executable;
  const binPath = join(getCliBinDir(), binName);
  try {
    const stdout = await runExecutable(binPath, ['--version']);
    const firstLine = stdout.split(/\r?\n/)[0].trim();
    return firstLine || null;
  } catch {
    return null;
  }
}

/**
 * 获取 npm 包最新版本（npm view <pkg> version）
 */
export async function getLatestVersion(pkg: string): Promise<string | null> {
  try {
    const stdout = await runNpm(['view', pkg, 'version']);
    const version = stdout.trim();
    return version || null;
  } catch {
    return null;
  }
}
