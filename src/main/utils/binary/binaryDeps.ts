// src/main/utils/binary/binaryDeps.ts
// info 运行时依赖模型与已安装依赖扫描（fail-closed 卸载预检）
import { runMise } from '../aiRuntime/codeCli/packageManager';

// info npm → node 运行时依赖映射（mise 隔离环境 npm 后端解释器为 node）
export const RUNTIME_DEPS: Readonly<Record<string, string>> = {
  npm: 'node',
};

// info 解析 npm 后端工具 spec 为裸包名（npm:@scope/pkg → @scope/pkg）
// info 收敛自 packageManager.ts（Task 4.1 将 packageManager 私有副本改为委托/删除）
export function stripNpmPrefix(spec: string): string {
  return spec.replace(/^npm:/, '');
}

// info 解析 mise ls --installed --json 为已安装工具 spec 列表
// info 输出异常抛错 —— 卸载预检 fail-closed 的依据（调用方必须拒绝继续破坏性卸载）
// info 收敛自 packageManager.ts
export function parseInstalledToolSpecs(stdout: string): string[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error('mise 返回了无效的已安装工具状态（JSON 解析失败）');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('mise 返回了无效的已安装工具状态（结构异常）');
  }
  const specs: string[] = [];
  for (const [spec, entries] of Object.entries(parsed as Record<string, unknown>)) {
    if (!Array.isArray(entries)) {
      throw new Error(`mise 返回了无效的已安装工具状态（条目 ${spec} 异常）`);
    }
    if (entries.length > 0) specs.push(spec);
  }
  return specs;
}

// info 默认 mise 执行（复用 packageManager.runMise 既有封装：隔离环境 + 超时 + 进程树清理 + 镜像注入）
function defaultRunMise(args: string[]): Promise<string> {
  return runMise(args);
}

// info 扫描已安装依赖：返回卸载 tool 后被牵连（依赖该 tool）的已安装工具名列表
// info 语义对齐 cherry installedRuntimeDependents fail-closed：扫描即预检，失败抛错
// info 实现：RUNTIME_DEPS 中命中被卸载包为运行时依赖的后端，其已安装工具（spec: 前缀）计入，排除被卸载工具自身
export async function installedRuntimeDependents(
  tool: string,
  opts?: { runMise?: (args: string[]) => Promise<string> },
): Promise<string[]> {
  const runMise = opts?.runMise ?? defaultRunMise;
  const stdout = await runMise(['ls', '--installed', '--json']);
  const installed = parseInstalledToolSpecs(stdout);
  const target = stripNpmPrefix(tool);
  const dependents = new Set<string>();
  for (const [spec, dependency] of Object.entries(RUNTIME_DEPS)) {
    // info 仅当被卸载包是某后端的运行时依赖时继续
    if (dependency !== target) continue;
    for (const installedSpec of installed) {
      // info 命中该后端的已安装工具（spec: 前缀），排除被卸载工具自身
      if (!installedSpec.startsWith(`${spec}:`)) continue;
      const name = stripNpmPrefix(installedSpec);
      if (name !== target) dependents.add(name);
    }
  }
  return [...dependents].sort();
}
