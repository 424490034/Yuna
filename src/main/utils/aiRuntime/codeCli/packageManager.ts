// info npm 全局安装/卸载/版本检测（基于内置 node + npm-cli.js）

import { execFile } from 'node:child_process';
import { join } from 'node:path';
import type { CodeCliToolPreset } from '../../../../shared/types/codeCli';
import { getNodeExecutablePath, getNpmCliJsPath, getCliPrefixDir, getCliBinDir } from './bundledNode';

// info 输出缓冲区上限（npm install 进度日志可能远超默认 1MB）
const MAX_BUFFER = 16 * 1024 * 1024;

/**
 * 执行内置 npm-cli（超时 120s，返回 stdout）
 * 失败时以 stderr 摘要（或错误消息）抛出
 */
function runNpm(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      getNodeExecutablePath(),
      [getNpmCliJsPath(), ...args],
      { timeout: 120_000, windowsHide: true, maxBuffer: MAX_BUFFER },
      (error, stdout, stderr) => {
        if (error) {
          const detail = (stderr ? String(stderr).trim() : '') || error.message;
          reject(new Error(detail));
          return;
        }
        resolve(String(stdout));
      },
    );
  });
}

/**
 * 直接执行外部可执行文件（超时 30s，返回 stdout）
 */
function runExecutable(binPath: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      binPath,
      args,
      { timeout: 30_000, windowsHide: true, maxBuffer: MAX_BUFFER },
      (error, stdout) => {
        if (error) {
          reject(error);
          return;
        }
        resolve(String(stdout));
      },
    );
  });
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
