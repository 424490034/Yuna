// info MCP 共享工具函数
// info 定义主进程与渲染进程之间共享的 MCP 工具函数
// info 与 cherry-studio 的 src/shared/utils/mcp.ts 对齐

import type { ContentBlock } from '@modelcontextprotocol/sdk/types.js';
import { ContentBlockSchema } from '@modelcontextprotocol/sdk/types.js';

// info 内置 MCP Server 名称常量
// info yuan-platform 使用 BuiltinId 类型（参见 aiRuntime/mcp/builtins/types.ts），
// info 此处提供运行时名称映射，用于跨进程识别内置 server
export const BUILTIN_MCP_SERVER_NAMES = {
  filesystem: 'builtin.filesystem',
  sequentialThinking: 'builtin.sequentialthinking',
  fetch: 'builtin.fetch',
  memory: 'builtin.memory',
  skills: 'builtin.skills',
  python: 'builtin.python',
  braveSearch: 'builtin.brave-search',
  difyKnowledge: 'builtin.dify-knowledge',
  didiMcp: 'builtin.didi-mcp',
  browser: 'builtin.browser',
  workspaceMemory: 'builtin.workspace-memory',
  builtinTools: 'builtin.builtin-tools',
  autonomyTools: 'builtin.autonomy-tools',
  cliTools: 'builtin.cli-tools',
} as const;

// info 内置 MCP Server 名称类型
export type BuiltinMcpServerName =
  (typeof BUILTIN_MCP_SERVER_NAMES)[keyof typeof BUILTIN_MCP_SERVER_NAMES];

// info 内置 MCP Server 名称数组
export const BUILTIN_MCP_SERVER_NAMES_ARRAY = Object.values(
  BUILTIN_MCP_SERVER_NAMES,
);

// info 判断是否为内置 MCP Server 名称
export const isBuiltinMcpServerName = (
  name: string,
): name is BuiltinMcpServerName => {
  return BUILTIN_MCP_SERVER_NAMES_ARRAY.some((n) => n === name);
};

// info MCP ContentBlock 类型守卫
// info 使用 MCP SDK 的 ContentBlockSchema 进行规范对齐的校验
export const isMcpContentBlock = (value: unknown): value is ContentBlock => {
  return ContentBlockSchema.safeParse(value).success;
};