// info 内置工具审批白名单
// info 定义需要审批和自动批准的内置 MCP 工具集合
// info 被运行时（settingsBuilder allowlist + agentTools 策略快照）用于决定哪些工具可免审批调用

// info 内置 MCP 服务端标识
export const CHERRY_BUILTIN_MCP_SERVER = 'cherry-tools'

// info 必须审批的内置工具集合
// info kb_manage 会变更用户知识库（新增/删除/刷新源），generate_image 会调用外部付费模型并持久化产物
// info 这类工具在自动化代理会话中必须经过用户逐次审批，绝不自动放行
export const CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES: ReadonlySet<string> = new Set<string>([
  'kb_manage',
  'generate_image',
])

// info 自动批准的内置工具集合
// info 仅包含只读查询类工具（文件搜索、代码搜索、文件列表、文件读取）
// info 这类工具不产生副作用，可安全地在代理会话中自动放行
export const CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES: ReadonlySet<string> = new Set<string>([
  'file_search',
  'code_search',
  'list_files',
  'read_file',
])

// info assistant MCP 自动批准工具集合
// info 仅 navigate 工具可自动批准（它只输出用户需自行点击的链接）
export const ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES: ReadonlySet<string> = new Set<string>([
  'navigate',
])

// info 将 mcp__cherry-tools__xxx 格式转换为裸工具名 xxx
// info 输入已是裸名时原样返回
export function toCherryBuiltinRuntimeName(toolName: string): string {
  // info 构建完整前缀
  const prefix = `mcp__${CHERRY_BUILTIN_MCP_SERVER}__`

  // info 以完整前缀开头时剥离前缀
  if (toolName.startsWith(prefix)) {
    return toolName.slice(prefix.length)
  }

  // info 其他情况原样返回
  return toolName
}
