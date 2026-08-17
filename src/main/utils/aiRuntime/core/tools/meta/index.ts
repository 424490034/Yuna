// info Meta-tools 模块入口
// info tool_search / tool_inspect / tool_invoke 三件套作为延迟工具的发现和调用入口
// info per-request 工厂构造，闭包捕获 allowedNames / inspectedNames（不注册到全局 ToolRegistry）
// info tool_exec（worker 沙箱）默认不注入 — 是相对渲染进程既有约束的实质权限升级面

import type { ToolRegistry } from '../ToolRegistry';
import { createToolSearchTool } from './toolSearch';
import { createToolInspectTool } from './toolInspect';
import { createToolInvokeTool } from './toolInvoke';
import { createToolExecEntry } from './toolExec';
import {
  TOOL_SEARCH_TOOL_NAME,
  TOOL_INSPECT_TOOL_NAME,
  TOOL_INVOKE_TOOL_NAME,
  TOOL_EXEC_TOOL_NAME,
  META_TOOL_NAMES,
} from './metaNames';

// info 重新导出工具名常量与集合（供 tools/index、messageBuilder 等引用）
// info 定义位于独立无依赖模块 metaNames，避免循环依赖导致的 TDZ 报错
export {
  TOOL_SEARCH_TOOL_NAME,
  TOOL_INSPECT_TOOL_NAME,
  TOOL_INVOKE_TOOL_NAME,
  TOOL_EXEC_TOOL_NAME,
  META_TOOL_NAMES,
};

// info 重新导出 meta-tool 工厂（供 applyDeferExposition per-request 注入）
export { createToolSearchTool, createToolInspectTool, createToolInvokeTool };

// info 重新导出 toolExec（仅在显式启用时使用，默认不注入）
export { createToolExecEntry };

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
