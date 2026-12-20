// info 市场插件依赖安装：固定生产依赖且禁止生命周期脚本，进程使用 execFile 参数数组
// info 依赖声明读取与参数组装为纯函数；真实安装在调用方显式触发

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { tryRunDshHostProcess } from './cordis/services/dshHostProcess';

// info 固定安装参数：生产依赖、忽略安装脚本
export const DEPENDENCY_INSTALL_ARGS = ['install', '--production', '--ignore-scripts'] as const;

// info 会重新启用生命周期脚本的参数（禁止透传）
const SCRIPT_ENABLING_ARGS: ReadonlySet<string> = new Set([
  '--foreground-scripts',
  '--run-scripts',
  '--no-ignore-scripts',
  'false',
]);

// info 依赖安装入参
export interface PluginDependencyInstallInput {
  dir: string;
  pluginName: string;
  pnpmCommand?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** 额外安装参数（脚本开关会被剔除，无法绕过 --ignore-scripts） */
  extraArgs?: readonly string[];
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

// info 是否为 --ignore-scripts 本体或其赋值形式
function isIgnoreScriptsArg(arg: string): boolean {
  return arg === '--ignore-scripts' || arg.startsWith('--ignore-scripts=');
}

// info 是否为显式启用脚本的参数（含 --ignore-scripts=false/0 与 --no-ignore-scripts）
function isScriptEnablingArg(arg: string): boolean {
  if (SCRIPT_ENABLING_ARGS.has(arg)) return true;
  if (arg.startsWith('--ignore-scripts=')) {
    const value = arg.slice('--ignore-scripts='.length).trim().toLowerCase();
    return value === 'false' || value === '0' || value === 'no';
  }
  return false;
}

/**
 * 断言参数始终禁用安装脚本：必须存在 --ignore-scripts 且不含任何启用脚本的参数。
 * @param args 待执行参数
 */
export function assertScriptsDisabledArgs(args: readonly string[]): void {
  const hasDisable = args.some((arg) => arg === '--ignore-scripts');
  const hasEnable = args.some((arg) => isScriptEnablingArg(arg));
  if (!hasDisable || hasEnable) {
    throw new Error('plugin-dependency-install-scripts-enabled');
  }
}

/**
 * 合并固定安装参数与额外参数：剔除所有脚本开关后仍强制 --ignore-scripts。
 * @param extraArgs 额外参数
 * @returns 最终参数（固定前缀 + 过滤后的额外参数）
 */
export function resolveDependencyInstallArgs(extraArgs: readonly string[] = []): string[] {
  const filtered = extraArgs.filter(
    (arg) => typeof arg === 'string' && !isIgnoreScriptsArg(arg) && !isScriptEnablingArg(arg),
  );
  const args = [...DEPENDENCY_INSTALL_ARGS, ...filtered];
  assertScriptsDisabledArgs(args);
  return args;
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
export function buildDependencyInstallCommand(
  pnpmCommand = 'pnpm',
  extraArgs: readonly string[] = [],
): { command: string; args: string[] } {
  return { command: pnpmCommand, args: resolveDependencyInstallArgs(extraArgs) };
}

// info 在插件目录执行依赖安装；无依赖时跳过
export async function installDeclaredDependencies(
  input: PluginDependencyInstallInput,
): Promise<PluginDependencyInstallResult> {
  const dependencies = readDeclaredDependencies(input.dir);
  if (dependencies.length === 0) return { installed: false, skipped: true };
  const { command, args } = buildDependencyInstallCommand(input.pnpmCommand, input.extraArgs);
  const dshResult = await tryRunDshHostProcess({
    kind: 'plugin-dep',
    label: `安装插件依赖: ${input.pluginName}`,
    command,
    args,
    cwd: input.dir,
    timeoutMs: input.timeoutMs ?? 120_000,
    ...(input.signal ? { signal: input.signal } : {}),
    maxOutputBytes: 2 * 1024 * 1024,
  });
  if (dshResult) {
    if (dshResult.timedOut || dshResult.aborted || dshResult.exitCode !== 0) {
      const detail = dshResult.stderr.trim() || (dshResult.timedOut ? '执行超时' : `退出码 ${String(dshResult.exitCode)}`);
      throw new Error(`插件 ${input.pluginName} 依赖安装失败: ${detail}`);
    }
    return {
      installed: true,
      skipped: false,
      ...(dshResult.stderr.trim() ? { stderr: dshResult.stderr.trim() } : {}),
    };
  }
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
