import { existsSync } from 'node:fs';
import { posix, win32 } from 'node:path';

// Windows Store 别名路径特征：别名排在候选末尾
const WINDOWS_ALIAS_PATTERN = /[\\/]WindowsApps[\\/]/i;

// Windows 可执行扩展名（PATHEXT 常见值）
const WINDOWS_EXECUTABLE_EXTENSIONS = ['.exe', '.cmd', '.bat'];

// 解释器发现依赖（便于测试注入）
export interface PythonDiscoveryDeps {
  // 环境变量（读取 PATH）
  env?: NodeJS.ProcessEnv;
  // 目标平台
  platform?: NodeJS.Platform;
  // 判定文件是否存在
  fileExists?: (file: string) => boolean;
}

// 判定是否为 Windows Store 别名
export function isWindowsStoreAlias(candidate: string): boolean {
  return WINDOWS_ALIAS_PATTERN.test(candidate);
}

// 按目标平台选取路径工具
function pathOps(platform: NodeJS.Platform): typeof posix {
  return platform === 'win32' ? win32 : posix;
}

// 生成某个命令在 PATH 中的可执行文件名
function executableNames(command: string, platform: NodeJS.Platform): string[] {
  if (platform !== 'win32') {
    return [command];
  }
  return [...WINDOWS_EXECUTABLE_EXTENSIONS.map((ext) => `${command}${ext}`), command];
}

// 枚举单个命令在 PATH 中的全部可执行路径
export function findExecutablesOnPath(
  command: string,
  deps: PythonDiscoveryDeps = {},
): string[] {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const fileExists = deps.fileExists ?? existsSync;
  const path = pathOps(platform);
  const pathValue = env.PATH ?? env.Path ?? '';
  const separator = platform === 'win32' ? ';' : ':';
  const found: string[] = [];
  const seen = new Set<string>();
  for (const dir of pathValue.split(separator)) {
    const trimmed = dir.trim();
    if (!trimmed) {
      continue;
    }
    for (const name of executableNames(command, platform)) {
      const file = path.join(trimmed, name);
      const key = platform === 'win32' ? file.toLowerCase() : file;
      if (seen.has(key) || !fileExists(file)) {
        continue;
      }
      seen.add(key);
      found.push(file);
    }
  }
  return found;
}

// 发现系统 Python 解释器：python3 优先，Windows Store 别名排到末尾
export function systemPythonCandidates(deps: PythonDiscoveryDeps = {}): string[] {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const found = [
    ...findExecutablesOnPath('python3', { ...deps, env, platform }),
    ...findExecutablesOnPath('python', { ...deps, env, platform }),
  ];
  if (platform !== 'win32') {
    return found;
  }
  // Store 别名保留但整体后置，避免 installer stub 抢先于真实解释器
  const real = found.filter((candidate) => !isWindowsStoreAlias(candidate));
  const alias = found.filter(isWindowsStoreAlias);
  return [...real, ...alias];
}

// 解析默认解释器候选：发现失败时回落到命令字面量
export function resolveDefaultInterpreterCandidates(
  fallback: readonly string[],
  deps: PythonDiscoveryDeps = {},
): string[] {
  const discovered = systemPythonCandidates(deps);
  return discovered.length > 0 ? discovered : [...fallback];
}
