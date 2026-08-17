// info meta-tools 名称常量与集合（独立无依赖模块）
// info 与 exec 运行时解耦：tools/index ↔ meta ↔ exec ↔ ToolCallProxy 存在循环依赖，
// info CJS 打包下若常量定义在环上会导致 "Cannot access 'META_TOOL_NAMES' before initialization"（TDZ）
// info 本模块无任何运行时依赖，打包时最先初始化，供各 meta-tool 与导出入口引用

// info tool_search 工具名常量
export const TOOL_SEARCH_TOOL_NAME = 'tool_search';

// info tool_inspect 工具名常量
export const TOOL_INSPECT_TOOL_NAME = 'tool_inspect';

// info tool_invoke 工具名常量
export const TOOL_INVOKE_TOOL_NAME = 'tool_invoke';

// info tool_exec 工具名常量
export const TOOL_EXEC_TOOL_NAME = 'tool_exec';

// info 工具常量集合 — 用于 filterToolsByActiveNames 等场景的"始终保留"判定
// info 语义说明：
// info   - 包含全部 4 个 meta-tool 名（tool_search/tool_inspect/tool_invoke/tool_exec）
// info   - tool_exec 默认不注入 ToolSet（见 meta/index 注释），加入此集合仅用于命名一致性
// info   - filterToolsByActiveNames 对未注入 ToolSet 的工具是 no-op（集合中有名但 ToolSet 中无对应工具时不会注入）
// info   - 不应用于"检测 ToolSet 是否已注入 meta-tools"——tool_exec 默认不在 ToolSet 中
export const META_TOOL_NAMES = new Set<string>([
  TOOL_SEARCH_TOOL_NAME,
  TOOL_INSPECT_TOOL_NAME,
  TOOL_INVOKE_TOOL_NAME,
  TOOL_EXEC_TOOL_NAME,
]);
