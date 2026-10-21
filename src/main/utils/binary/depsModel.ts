// info 运行时依赖模型（单一事实源）：工具 spec 前缀 → 该后端依赖的裸包名
// info 后端映射说明：npm 后端的解释器是 node（mise 隔离环境下由 node 提供）
export const RUNTIME_DEPS: Readonly<Record<string, string>> = {
  npm: 'node',
};

/** 解析 npm 后端工具 spec 为裸包名（npm:@scope/pkg → @scope/pkg） */
export function stripNpmPrefix(spec: string): string {
  return spec.replace(/^npm:/, '');
}

/**
 * 解析 mise ls --installed --json 为已安装工具 spec 列表
 * 输出异常（非 JSON / 非对象 / 条目非数组）抛错 —— 卸载预检 fail-closed 的依据
 */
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

/**
 * 依据 RUNTIME_DEPS 判定卸载 tool 后被牵连的已安装工具。
 * fail-closed 语义：扫描失败直接向上抛错，由调用方拒绝破坏性卸载。
 * runMise 由调用方注入，避免本模块反向依赖包管理器实现（防止循环引用）。
 */
export async function findRuntimeDependents(
  tool: string,
  runMise: (args: string[]) => Promise<string>,
): Promise<string[]> {
  const stdout = await runMise(['ls', '--installed', '--json']);
  const installed = parseInstalledToolSpecs(stdout);
  const target = stripNpmPrefix(tool);
  const dependents = new Set<string>();
  for (const [specPrefix, dependency] of Object.entries(RUNTIME_DEPS)) {
    // info 仅当被卸载包是某后端的运行时依赖时继续
    if (dependency !== target) continue;
    for (const installedSpec of installed) {
      // info 命中该后端的已安装工具（<后端>: 前缀），排除被卸载工具自身
      if (!installedSpec.startsWith(`${specPrefix}:`)) continue;
      const name = stripNpmPrefix(installedSpec);
      if (name !== target) dependents.add(name);
    }
  }
  return [...dependents].sort();
}
