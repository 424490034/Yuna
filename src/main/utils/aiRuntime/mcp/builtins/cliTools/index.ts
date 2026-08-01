// info CLI 工具管理 MCP Server
// info 对标 cherry-studio CherryCliTools,提供 cli_list/cli_search/cli_install 工具
// info cli_list 列出已安装的 CLI 工具清单,cli_search/cli_install 为预留接口
// info 通过 BinaryManager 获取已安装的工具信息

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { getRuntimeBinDir } from '../../../../binary/binaryEnv';
import { existsSync } from 'fs';
import { join } from 'path';

// info 工具名常量(对齐 cherry-studio cherryCliTools)
export const CLI_LIST_TOOL_NAME = 'cli_list';
export const CLI_SEARCH_TOOL_NAME = 'cli_search';
export const CLI_INSTALL_TOOL_NAME = 'cli_install';

// info CLI 工具名集合
export const CHERRY_CLI_TOOL_NAMES = [
  CLI_LIST_TOOL_NAME,
  CLI_SEARCH_TOOL_NAME,
  CLI_INSTALL_TOOL_NAME,
] as const;

// info 工具清单条目类型
interface ToolInventoryEntry {
  name: string;
  path: string;
  status: 'ready' | 'unavailable';
  recipe?: string;
}

// info 执行 cli_list 工具
// info 列出 yuan-platform 已安装的 CLI 工具清单(含 bundled binaries)
async function executeCliList(): Promise<{
  content: Array<{ type: 'text'; text: string }>;
}> {
  try {
    const binDir = getRuntimeBinDir();
    const tools: ToolInventoryEntry[] = [];

    // info 检查 bundled 二进制文件
    const bundledBinaries = [
      { name: 'rg', binary: 'rg' },
    ];

    for (const { name, binary } of bundledBinaries) {
      const binPath = join(binDir, binary + (process.platform === 'win32' ? '.exe' : ''));
      tools.push({
        name,
        path: binPath,
        status: existsSync(binPath) ? 'ready' : 'unavailable',
      });
    }

    aiLogger.info(`[CherryCliTools:cli_list] 查询成功: tools=${tools.length}`);

    return {
      content: [{ type: 'text', text: JSON.stringify({ tools }) }],
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[CherryCliTools:cli_list] 查询失败: ${errorMsg}`);
    return {
      content: [{ type: 'text', text: JSON.stringify({ error: errorMsg }) }],
    };
  }
}

// info 执行 cli_search 工具
// info 预留接口:yuan-platform 暂不支持 mise registry 搜索
async function executeCliSearch(args: {
  query: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  aiLogger.info(`[CherryCliTools:cli_search] 查询: ${args.query}`);
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          message: 'CLI 工具搜索功能暂未开放。请使用 cli_list 查看已安装的工具清单。',
          query: args.query,
          results: [],
        }),
      },
    ],
  };
}

// info 执行 cli_install 工具
// info 预留接口:yuan-platform 暂不支持通过 MCP 安装 CLI 工具
async function executeCliInstall(args: {
  name: string;
  tool: string;
  requestedVersion?: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  aiLogger.info(
    `[CherryCliTools:cli_install] 安装请求: name=${args.name}, tool=${args.tool}`,
  );
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          message: 'CLI 工具安装功能暂未开放。请手动安装所需工具后重试。',
          name: args.name,
          tool: args.tool,
          requestedVersion: args.requestedVersion,
        }),
      },
    ],
  };
}

// info 创建 CLI 工具管理 MCP Server
export async function createCherryCliToolsServer(): Promise<McpServer> {
  const server = new McpServer(
    { name: 'cherry-cli-tools', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 注册 cli_list 工具
  server.registerTool(
    CLI_LIST_TOOL_NAME,
    {
      description:
        '列出当前已安装的 CLI 工具清单。结果包含工具名称、路径和状态(ready/unavailable)。',
      inputSchema: {},
    },
    async () => executeCliList(),
  );

  // info 注册 cli_search 工具
  server.registerTool(
    CLI_SEARCH_TOOL_NAME,
    {
      description:
        '在 CLI 工具注册表中搜索可执行文件。结果包含 name 和 tool 字段，供 cli_install 使用。',
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .describe('要搜索的可执行文件名称'),
      },
    },
    async (args) => executeCliSearch(args as { query: string }),
  );

  // info 注册 cli_install 工具
  server.registerTool(
    CLI_INSTALL_TOOL_NAME,
    {
      description:
        '安装可复用的 CLI 工具到隔离环境中。接受 cli_search 返回的 name/recipe。需要用户审批。',
      inputSchema: {
        name: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .describe('PATH 上的可执行文件名称'),
        tool: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .describe('mise 工具配方,如 npm:@scope/package, pipx:package, github:owner/repo'),
        requestedVersion: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .optional()
          .describe('请求的版本号'),
      },
    },
    async (args) =>
      executeCliInstall(args as {
        name: string;
        tool: string;
        requestedVersion?: string;
      }),
  );

  return server;
}

// info 构建 CLI 工具使用指导段落
export function buildCherryCliToolsGuidance(): string {
  return `## CLI 工具使用指导

你可以使用以下 CLI 工具管理已安装的命令行工具:

- \`cli_list\`: 列出当前已安装的 CLI 工具清单。显示工具名称、路径和状态。
- \`cli_search\`: 在 CLI 工具注册表中搜索可执行文件。返回 name 和 tool 字段供 cli_install 使用。
- \`cli_install\`: 安装可复用的 CLI 工具(需审批)。接受 cli_search 返回的 name/recipe。

使用原则:
- 优先使用 cli_list 查看已安装的工具
- 安装前使用 cli_search 确认工具可用性
- cli_install 涉及系统变更,需用户审批`;
}