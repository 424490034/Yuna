/**
 * pluginHostToolchain — 插件管线的宿主内置工具链解析。
 *
 * 平台约定：插件安装/依赖物化执行的 npm/pnpm 优先走内置工具链
 * （resources/binaries 解包 mise + mise 管理的 node runtime，运行时目录
 * `~/.yuan-platform/bin/`），系统 PATH 仅兜底；子进程 PATH 均前置内置目录。
 */
import fs from 'node:fs';
import path from 'node:path';

import {
  dedupePathSegments,
  getBinaryExecutionEnv,
  getBinarySearchDirs,
  getMiseNodeBinDir,
  getMiseNodeExecutablePath,
} from '../../../binary/binaryEnv';
import { ensureMiseNodeReady } from '../../../binary/binaryUnpacker';

/** 包管理器种类（与 pluginPackageManager 保持一致） */
export type PluginToolchainKind = 'npm' | 'pnpm';

/** 解析结果 */
export interface PluginToolchainCommand {
  /** 可执行文件绝对路径（内置命中）或裸命令名（系统 PATH 兜底） */
  command: string;
  /** 子进程环境（PATH 前置内置工具链目录 + MISE_* 隔离目录） */
  env: Record<string, string>;
  /** 是否命中内置工具链（mise node 发行） */
  builtin: boolean;
  /**
   * 是否需要 shell 启动（.cmd/.bat shim 必须 shell：Node ≥18.20 禁止无 shell
   * 直接 spawn .cmd，会报 EINVAL）。mise node 发行（win32）的 npm 只有 .cmd
   * 形态，内置命中同样需要 shell——「内置=exe 直执行」的假设不成立。
   */
  requiresShell: boolean;
}

/** 是否 Windows */
const WIN = process.platform === 'win32';

/** mise node bin 目录内的可执行文件候选（npm 由 node 发行自带；pnpm 需已随包安装） */
function builtinCandidates(kind: PluginToolchainKind): string[] {
  const base = getMiseNodeBinDir();
  const names = WIN
    ? kind === 'npm'
      ? ['npm.exe', 'npm.cmd', 'npm']
      : ['pnpm.exe', 'pnpm.cmd', 'pnpm']
    : [kind];
  return names.map((name) => path.join(base, name));
}

/** 在系统 PATH 上查找 kind 的可执行文件（Windows 依次尝试 .exe/.cmd/裸名） */
function findOnPath(kind: PluginToolchainKind): string | null {
  const exts = WIN ? ['.exe', '.cmd', ''] : [''];
  const dirs = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = path.join(dir, `${kind}${ext}`);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // info 不可读目录跳过
      }
    }
  }
  return null;
}

/** 内置工具链目录前置的子进程 PATH */
export function pluginToolchainPath(): string {
  return dedupePathSegments([...getBinarySearchDirs(), getMiseNodeBinDir(), process.env.PATH ?? ''].join(path.delimiter));
}

/** 内置工具链目录前置的子进程环境（含 MISE_* 隔离目录） */
export function pluginToolchainEnv(): Record<string, string> {
  return { ...getBinaryExecutionEnv(), PATH: pluginToolchainPath() };
}

/**
 * 确保内置 mise node 就绪（幂等；下载失败仅返回 false，不抛出）
 *
 * @returns mise node 可执行文件是否就绪
 */
export async function ensureHostToolchainReady(): Promise<boolean> {
  await ensureMiseNodeReady();
  return fs.existsSync(getMiseNodeExecutablePath());
}

/**
 * 解析包管理器命令：内置 mise node 优先，系统 PATH 兜底。
 *
 * @param kind 包管理器种类
 * @returns 命令与环境
 */
export async function resolvePluginToolchainCommand(kind: PluginToolchainKind): Promise<PluginToolchainCommand> {
  const env = pluginToolchainEnv();
  if (await ensureHostToolchainReady()) {
    for (const candidate of builtinCandidates(kind)) {
      if (fs.existsSync(candidate)) {
        return { command: candidate, env, builtin: true, requiresShell: commandNeedsShell(candidate) };
      }
    }
  }
  const fallback = findOnPath(kind) ?? kind;
  return { command: fallback, env, builtin: false, requiresShell: commandNeedsShell(fallback) };
}

/** 判断命令是否需要 shell 启动（win32 的 .cmd/.bat shim 必须 shell，否则 spawn EINVAL） */
function commandNeedsShell(command: string): boolean {
  return WIN && /\.(cmd|bat)$/i.test(command);
}
