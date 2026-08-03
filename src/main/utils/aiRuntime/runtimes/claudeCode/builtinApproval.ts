// info 内置工具审批列表

// info 定义自动批准的内置 MCP 工具集合（裸工具名）
// info 被运行时（settingsBuilder allowlist + agentTools 策略快照）用于决定哪些工具可免审批调用

// info 内置 MCP 服务端标识（yuna-tools 主服务）
export const YUNA_BUILTIN_MCP_SERVER = 'yuna-tools';

// info 内置 MCP 服务端标识（自主 Agent 行为服务：调度/通知/配置）
export const AUTONOMY_TOOLS_MCP_SERVER = 'autonomy-tools';

// info 内置 MCP 服务端标识（CLI 查询服务）
export const CLI_TOOLS_MCP_SERVER = 'cli-tools';

// info 自主 Agent 工具自动审批列表（裸工具名，autonomy-tools 服务）
// info 包含调度本代理任务、向用户通道发送通知、管理本代理配置等应用内自主行为工具
// info 其副作用局限于应用内部，可安全地在代理会话中自动放行
// info 消费处通过 toBuiltinRuntimeName(AUTONOMY_TOOLS_MCP_SERVER, name) 生成完整运行时名
export const AUTONOMY_TOOLS_AUTO_APPROVED: ReadonlyArray<string> = [
  'cron_list',
  'cron_create',
  'cron_delete',
  'cron_trigger',
  'notify',
  'config_get',
  'config_set',
];

// info CLI 工具自动审批列表（裸工具名，cli-tools 服务）
// info cli_list/cli_search 为查询类工具可自动放行
// info cli_install 涉及实际安装副作用，仍需审批（不在白名单内）
export const CLI_TOOLS_AUTO_APPROVED: ReadonlyArray<string> = [
  'cli_list',
  'cli_search',
];

// info 构造工具的完整运行时名（注入 mcp__<server>__ 前缀）
// info 输入裸工具名（如 cron_list）返回完整名（mcp__autonomy-tools__cron_list）
// info server 可带 mcp__ 前缀也可不带，函数自动规范化
// info 工具名已是完整名时原样返回，避免重复前缀（幂等）
export function toBuiltinRuntimeName(server: string, tool: string): string {
  const normalizedServer = server.startsWith('mcp__') ? server : `mcp__${server}`;
  if (tool.startsWith(`${normalizedServer}__`)) {
    return tool;
  }
  return `${normalizedServer}__${tool}`;
}
