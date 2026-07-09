// info Meta-tools 模块入口
// info tool_search / tool_inspect / tool_invoke 三件套作为延迟工具的发现和调用入口
// info per-request 工厂构造，闭包捕获 allowedNames / inspectedNames（不注册到全局 ToolRegistry）
// info tool_exec（worker 沙箱）默认不注入 — 是相对渲染进程既有约束的实质权限升级面
// info 对齐 cherry-studio meta/index.ts

import type { ToolRegistry } from '../ToolRegistry';
import { createToolSearchTool, TOOL_SEARCH_TOOL_NAME } from './toolSearch';
import { createToolInspectTool, TOOL_INSPECT_TOOL_NAME } from './toolInspect';
import { createToolInvokeTool, TOOL_INVOKE_TOOL_NAME } from './toolInvoke';
import { TOOL_EXEC_TOOL_NAME } from './toolExec';

// info 重新导出 meta-tool 工厂（供 applyDeferExposition per-request 注入）
export {
  createToolSearchTool,
  TOOL_SEARCH_TOOL_NAME,
  createToolInspectTool,
  TOOL_INSPECT_TOOL_NAME,
  createToolInvokeTool,
  TOOL_INVOKE_TOOL_NAME,
};

// info 重新导出 toolExec（仅在显式启用时使用，默认不注入）
export { createToolExecEntry, TOOL_EXEC_TOOL_NAME } from './toolExec';

// info 工具常量集合 — 用于 filterToolsByActiveNames 等场景的"始终保留"判定
// info 语义说明：
// info   - 包含全部 4 个 meta-tool 名（tool_search/tool_inspect/tool_invoke/tool_exec）
// info   - tool_exec 默认不注入 ToolSet（见 line 4 注释），加入此集合仅用于命名一致性
// info   - filterToolsByActiveNames 对未注入 ToolSet 的工具是 no-op（集合中有名但 ToolSet 中无对应工具时不会注入）
// info   - 不应用于"检测 ToolSet 是否已注入 meta-tools"——tool_exec 默认不在 ToolSet 中
export const META_TOOL_NAMES = new Set<string>([
  TOOL_SEARCH_TOOL_NAME,
  TOOL_INSPECT_TOOL_NAME,
  TOOL_INVOKE_TOOL_NAME,
  TOOL_EXEC_TOOL_NAME,
]);

// info 创建 per-request meta-tools 三件套（不含 tool_exec）
// info 由 applyDeferExposition 调用，meta-tools 闭包捕获 allowedNames / inspectedNames
export function createMetaTools(
  registry: ToolRegistry,
  allowedNames: ReadonlySet<string>,
  inspectedNames: Set<string>,
  deferredNames: ReadonlySet<string>,
): Record<string, ReturnType<typeof createToolSearchTool>> {
  return {
    [TOOL_SEARCH_TOOL_NAME]: createToolSearchTool(registry, deferredNames, inspectedNames),
    [TOOL_INSPECT_TOOL_NAME]: createToolInspectTool(registry, allowedNames, inspectedNames),
    [TOOL_INVOKE_TOOL_NAME]: createToolInvokeTool(registry, allowedNames, inspectedNames),
  };
}
