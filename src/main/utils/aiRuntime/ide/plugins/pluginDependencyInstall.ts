// info 市场插件依赖安装：固定生产依赖且禁止生命周期脚本，进程使用 execFile 参数数组
// info 依赖声明读取与参数组装为纯函数；真实安装在调用方显式触发

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// info 固定安装参数：生产依赖、忽略安装脚本
export const DEPENDENCY_INSTALL_ARGS = ['install', '--production', '--ignore-scripts'] as const;

// info 依赖安装入参
export interface PluginDependencyInstallInput {
  dir: string;
  pluginName: string;
  pnpmCommand?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

// info 依赖安装结果
export interface PluginDependencyInstallResult {
  installed: boolean;
  skipped: boolean;
  stderr?: string;
}

// info 判断普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 读取插件声明式依赖（dependencies + optionalDependencies），去重并排序
export function readDeclaredDependencies(dir: string): string[] {
  try {
    const raw = fs.readFileSync(path.join(dir, 'package.json'), 'utf8');
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return [];
    const names = new Set<string>();
    for (const field of ['dependencies', 'optionalDependencies']) {
      const group = parsed[field];
      if (!isRecord(group)) continue;
      for (const name of Object.keys(group)) names.add(name);
    }
    return [...names].sort((left, right) => left.localeCompare(right));
  } catch {
    // info manifest 缺失或非法时视为无依赖，交由完整性校验负责报错
    return [];
  }
}

// info 组装安装命令：参数数组，禁止 shell 字符串
export function buildDependencyInstallCommand(pnpmCommand = 'pnpm'): { command: string; args: string[] } {
  return { command: pnpmCommand, args: [...DEPENDENCY_INSTALL_ARGS] };
}

// info 在插件目录执行依赖安装；无依赖时跳过
export async function installDeclaredDependencies(
  input: PluginDependencyInstallInput,
): Promise<PluginDependencyInstallResult> {
  const dependencies = readDeclaredDependencies(input.dir);
  if (dependencies.length === 0) return { installed: false, skipped: true };
  const { command, args } = buildDependencyInstallCommand(input.pnpmCommand);
  return await new Promise<PluginDependencyInstallResult>((resolve, reject) => {
    execFile(
      command,
      args,
      {
        cwd: input.dir,
        timeout: input.timeoutMs ?? 120_000,
        windowsHide: true,
        ...(input.signal ? { signal: input.signal } : {}),
      },
      (error, _stdout, stderr) => {
        if (error) {
          reject(new Error(`插件 ${input.pluginName} 依赖安装失败: ${error.message}`));
          return;
        }
        resolve({ installed: true, skipped: false, ...(stderr.trim() ? { stderr: stderr.trim() } : {}) });
      },
    );
  });
}

// info 插件安装作用域
export type PluginInstallScope = 'user' | 'project';

// info scope 解析结果
export type PluginInstallScopeResolution =
  | { ok: true; scope: PluginInstallScope }
  | { ok: false; error: 'ambiguous-scope-requires-selection' | 'scope-required' | 'invalid-scope' };

// info 判断合法 scope
function isPluginInstallScope(value: string): value is PluginInstallScope {
  return value === 'user' || value === 'project';
}

// info 解析安装 scope：显式优先，其次唯一安装记录，双装要求选择
export function resolvePluginInstallScope(input: {
  requested?: string;
  installedScopes?: readonly PluginInstallScope[];
}): PluginInstallScopeResolution {
  if (input.requested !== undefined) {
    if (!isPluginInstallScope(input.requested)) return { ok: false, error: 'invalid-scope' };
    return { ok: true, scope: input.requested };
  }
  const scopes = new Set<PluginInstallScope>(input.installedScopes ?? []);
  if (scopes.size > 1) return { ok: false, error: 'ambiguous-scope-requires-selection' };
  const only = scopes.values().next().value;
  if (only === undefined) return { ok: false, error: 'scope-required' };
  return { ok: true, scope: only };
}
