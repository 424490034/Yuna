/**
 * 二进制环境变量工具
 * 提供二进制搜索路径、PATH 合并等环境变量工具
 */
import { delimiter, join, resolve } from 'path';
import { homedir } from 'os';
import { existsSync, mkdirSync } from 'fs';

/**
 * 获取运行时二进制目录（cherry.bin 等价）
 * 路径：~/.yuan-platform/bin
 */
export function getRuntimeBinDir(): string {
  const dir = resolve(join(homedir(), '.yuan-platform', 'bin'));
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }
  return dir;
}

/**
 * 获取 shims 目录
 * 路径：~/.yuan-platform/bin/shims
 */
export function getBinaryShimsDir(): string {
  return join(getRuntimeBinDir(), 'shims');
}

/**
 * 获取二进制搜索路径列表（按优先级顺序）
 * 1. shims 目录
 * 2. 运行时二进制目录
 * 3. MinGit cmd 目录（仅 Windows，暂未启用）
 */
export function getBinarySearchDirs(): string[] {
  return [getBinaryShimsDir(), getRuntimeBinDir()];
}

/**
 * 获取 mise 运行时目录
 * 路径：~/.yuan-platform/bin/mise
 * 暂未启用，预留以备后续 mise 集成
 */
export function getMiseDir(): string {
  return join(getRuntimeBinDir(), 'mise');
}

/**
 * 获取 mise shims 目录
 * 路径：~/.yuan-platform/bin/mise/shims
 * mise 激活后会在该目录创建工具 shims（node、uv 等）
 */
export function getMiseShimsDir(): string {
  return join(getMiseDir(), 'shims');
}

/**
 * 获取 mise 已安装工具目录
 * 路径：~/.yuan-platform/bin/mise/installs
 */
export function getMiseInstallsDir(): string {
  return join(getMiseDir(), 'installs');
}

/**
 * 获取 MinGit 运行时目录
 * 路径：~/.yuan-platform/bin/mingit
 * 仅 Windows 平台，暂未启用
 */
export function getMinGitDir(): string {
  return join(getRuntimeBinDir(), 'mingit');
}

/**
 * 获取 MinGit cmd 目录（git.exe 所在目录）
 * 路径：~/.yuan-platform/bin/mingit/cmd
 */
export function getMinGitCmdDir(): string {
  return join(getMinGitDir(), 'cmd');
}

/**
 * 获取 MinGit usr/bin 目录（包含 shell 工具）
 * 路径：~/.yuan-platform/bin/mingit/usr/bin
 */
export function getMinGitUsrBinDir(): string {
  return join(getMinGitDir(), 'usr', 'bin');
}

/**
 * 获取二进制执行环境变量
 * 当前不需要额外环境变量，返回空对象
 * 后续 mise 启用后可在此注入 MISE_DATA_DIR 等环境变量
 */
export function getBinaryExecutionEnv(): Record<string, string> {
  return {};
}

/**
 * 去重 PATH 段
 */
export function dedupePathSegments(pathStr: string): string {
  const segments = pathStr.split(delimiter);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const seg of segments) {
    const normalized = resolve(seg);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(seg);
    }
  }
  return result.join(delimiter);
}

/**
 * 合并二进制搜索目录到现有 PATH
 * @param existingPath - 现有的 PATH 值
 * @returns 合并后的 PATH
 */
export function mergeBinaryExecutionEnv(existingPath: string): string {
  const searchDirs = getBinarySearchDirs();
  const merged = [...searchDirs, existingPath];
  return dedupePathSegments(merged.join(delimiter));
}

/**
 * 获取完整的二进制执行环境（PATH + 自定义环境变量）
 * @returns 环境变量对象
 */
export function getBinaryEnv(): Record<string, string> {
  return {
    PATH: mergeBinaryExecutionEnv(process.env.PATH || ''),
    ...getBinaryExecutionEnv(),
  };
}
