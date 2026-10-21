// info 已安装运行时依赖扫描（卸载预检 fail-closed）
// info 依赖模型与解析逻辑收敛在 depsModel（单一事实源），本模块只提供 mise 执行注入
import { runMise } from '../aiRuntime/codeCli/packageManager';
import { findRuntimeDependents } from './depsModel';

export {
  RUNTIME_DEPS,
  parseInstalledToolSpecs,
  stripNpmPrefix,
} from './depsModel';

// info 默认 mise 执行（复用 packageManager.runMise 既有封装：隔离环境 + 超时 + 进程树清理 + 镜像注入）
function defaultRunMise(args: string[]): Promise<string> {
  return runMise(args);
}

/**
 * 扫描已安装依赖：返回卸载 tool 后被牵连（依赖该 tool）的已安装工具名列表。
 * fail-closed 语义：扫描失败抛错，调用方必须拒绝继续破坏性卸载。
 */
export async function installedRuntimeDependents(
  tool: string,
  opts?: { runMise?: (args: string[]) => Promise<string> },
): Promise<string[]> {
  return findRuntimeDependents(tool, opts?.runMise ?? defaultRunMise);
}
