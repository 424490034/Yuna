/**
 * CUA 验收实例的模型工具白名单：官方原始 cua、真实 CUA 增强插件 whale 与只读 skill 加载器。
 * 不能放行 cua_run_code、cua_flow、终端或文件工具。
 */
const CUA_ACCEPTANCE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'cua',
  'whale',
  'skill',
]);

/**
 * 原地删除白名单外的工具，返回保留下来的工具名。
 * @param tools 待收敛的模型可见工具集
 * @returns 保留的工具名
 */
export function filterCuaAcceptanceTools(
  tools: Record<string, unknown>,
): string[] {
  for (const name of Object.keys(tools)) {
    if (!CUA_ACCEPTANCE_TOOL_NAMES.has(name)) {
      delete tools[name];
    }
  }
  return Object.keys(tools);
}
