// info CLI 工具管理 MCP Server
// info 对标 cherry-studio YunaCliTools,提供 cli_list 工具
// info cli_search/cli_install 依赖 mise 注册表,当前未接入,故不注册占位工具
// info 通过 BinaryManager 获取已安装的工具信息

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiLogger } from '../../../../logger';
import { getRuntimeBinDir } from '../../../../binary/binaryEnv';
import { existsSync } from 'fs';
import { join } from 'path';

// info 工具名常量(对齐 cherry-studio cherryCliTools)
export const CLI_LIST_TOOL_NAME = 'cli_list';

// info CLI 工具名集合
export const YUNA_CLI_TOOL_NAMES = [CLI_LIST_TOOL_NAME] as const;

// info 工具清单条目类型
interface ToolInventoryEntry {
  name: string;
  path: string;
  status: 'ready' | 'unavailable';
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
    const bundledBinaries = [{ name: 'rg', binary: 'rg' }];

    for (const { name, binary } of bundledBinaries) {
      const binPath = join(binDir, binary + (process.platform === 'win32' ? '.exe' : ''));
      tools.push({
        name,
        path: binPath,
        status: existsSync(binPath) ? 'ready' : 'unavailable',
      });
    }

    aiLogger.info(`[YunaCliTools:cli_list] 查询成功: tools=${tools.length}`);

    return {
      content: [{ type: 'text', text: JSON.stringify({ tools }) }],
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[YunaCliTools:cli_list] 查询失败: ${errorMsg}`);
    return {
      content: [{ type: 'text', text: JSON.stringify({ error: errorMsg }) }],
    };
  }
}

// info 创建 CLI 工具管理 MCP Server
export async function createYunaCliToolsServer(): Promise<McpServer> {
  const server = new McpServer(
    { name: 'yuna-cli-tools', version: '1.0.0' },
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

  return server;
}

// info 构建 CLI 工具使用指导段落
export function buildYunaCliToolsGuidance(): string {
  return `## CLI 工具使用指导

你可以使用以下 CLI 工具管理已安装的命令行工具:

- \`cli_list\`: 列出当前已安装的 CLI 工具清单。显示工具名称、路径和状态。

使用原则:
- 优先使用 cli_list 查看已安装的工具`;
}
