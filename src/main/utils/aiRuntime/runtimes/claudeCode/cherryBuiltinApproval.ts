// info 内置工具审批白名单
// info 定义需要审批和自动批准的内置 MCP 工具集合
// info 被运行时（settingsBuilder allowlist + agentTools 策略快照）用于决定哪些工具可免审批调用
// info 函数与集合方向对齐上游设计:裸工具名 + toCherryBuiltinRuntimeName 注入完整运行时名

// info 内置 MCP 服务端标识
export const CHERRY_BUILTIN_MCP_SERVER = 'cherry-tools';

// info 必须审批的内置工具集合
// info kb_manage 会变更用户知识库（新增/删除/刷新源），generate_image 会调用外部付费模型并持久化产物
// info 这类工具在自动化代理会话中必须经过用户逐次审批，绝不自动放行
export const CHERRY_BUILTIN_APPROVAL_REQUIRED_TOOL_NAMES: ReadonlySet<string> = new Set<string>([
  'kb_manage',
  'generate_image',
]);

// info 自动批准的内置工具集合
// info 包含两类只读/声明类工具：
// info 1) SDK 内置只读工具（文件搜索、代码搜索、文件列表、文件读取）
// info 2) cherry-tools 内置工具中仅读查询或仅驱动应用内自主行为的工具：
// info    - web_search / web_fetch / kb_search / kb_read / kb_list：纯读取互联网或知识库内容
// info    - report_artifacts：仅在任务结束时声明交付物，不产生破坏性副作用
// info    - cron / notify / config：驱动应用内自主行为（调度本代理任务、向用户通道发送通知、管理本代理配置）
// info    其副作用局限于应用内部，可安全地在代理会话中自动放行
export const CHERRY_BUILTIN_AUTO_APPROVED_TOOL_NAMES: ReadonlySet<string> = new Set<string>([
  // info SDK 内置只读工具
  'file_search',
  'code_search',
  'list_files',
  'read_file',
  // info cherry-tools 网页/知识库只读查询工具
  'web_search',
  'web_fetch',
  'kb_search',
  'kb_read',
  'kb_list',
  // info cherry-tools 交付物声明工具
  'report_artifacts',
  // info cherry-tools 应用内自主行为工具
  'cron',
  'notify',
  'config',
]);

// info assistant MCP 自动批准工具集合
// info 仅 navigate 可自动批准：
// info navigate 仅输出用户需自行点击的链接，本身不产生副作用
// info diagnose 读取本地日志/源码/配置等机器数据，必须经过人工审批以避免不可信内容触发的注入链
// info 集合保存完整运行时名（带 mcp__assistant__ 前缀），与 SDK allowlist 输入一致
export const ASSISTANT_AUTO_APPROVED_RUNTIME_NAMES: ReadonlySet<string> = new Set<string>([
  'mcp__assistant__navigate',
]);

// info 构造工具的完整运行时名（注入 mcp__cherry-tools__ 前缀）
// info 输入裸工具名（如 web_search）返回完整名（mcp__cherry-tools__web_search）
// info 输入已是完整名时原样返回，避免重复前缀
export function toCherryBuiltinRuntimeName(toolName: string): string {
  // info 构建完整前缀
  const prefix = `mcp__${CHERRY_BUILTIN_MCP_SERVER}__`;

  // info 已含完整前缀时原样返回（幂等）
  if (toolName.startsWith(prefix)) {
    return toolName;
  }

  // info 注入前缀
  return `${prefix}${toolName}`;
}
