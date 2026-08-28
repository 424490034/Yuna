// info CLI 工具管理 MCP Server
// info 对标 cherry-studio cherryCliTools，提供 cli_list/cli_search/cli_install 三工具
// info cli_search 查询 mise registry 推荐安装配方；cli_install 委托 BinaryManager 按需安装（需审批）

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { BinaryManager } from '../../../../binary/BinaryManager';
import { getRuntimeBinDir } from '../../../../binary/binaryEnv';
import { existsSync } from 'fs';
import { join } from 'path';

// info 工具名常量(对齐 cherry-studio cherryCliTools)
export const CLI_LIST_TOOL_NAME = 'cli_list';
export const CLI_SEARCH_TOOL_NAME = 'cli_search';
export const CLI_INSTALL_TOOL_NAME = 'cli_install';

// info cli_search 入参 schema（可执行名模糊搜索）
const cliSearchInputSchema = z.object({
  query: z.string().trim().min(1).max(200).describe('要搜索的可执行名称'),
});

// info cli_install 入参 schema（可执行名 + mise 安装配方 + 可选版本 pin）
const cliInstallInputSchema = z.object({
  name: z.string().trim().min(1).max(100).describe('放置到 PATH 的可执行名'),
  tool: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe('确切的 mise 安装配方,例如 npm:@scope/package、pipx:package、github:owner/repo'),
  requestedVersion: z.string().trim().min(1).max(200).optional(),
});

// info 统一 JSON 文本结果包装（失败时置 isError 由宿主呈现错误态）
function toJsonResult(value: unknown, isError = false): {
  content: Array<{ type: 'text'; text: string }>;
  isError?: boolean;
} {
  return {
    content: [{ type: 'text', text: JSON.stringify(value) }],
    ...(isError ? { isError: true } : {}),
  };
}

// info 工具清单条目类型（recipe 为 mise 安装配方，version 为当前应用版本）
// info status 对齐 cherry ManagedCliStatus 语义：ready/not_installed 之外归为 unavailable
interface ToolInventoryEntry {
  name: string;
  path?: string;
  status: 'ready' | 'unavailable' | 'not_installed';
  recipe?: string;
  version?: string;
}

// info 执行 cli_list 工具
// info 列出 yuan-platform 已安装/已定义的 CLI 工具完整清单：bundled binaries + 受管工具定义（含应用快照）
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

    // info 聚合受管工具定义与应用快照（对齐 cherry getToolInventory：完整清单而非仅 bundled）
    const definitions = await BinaryManager.getToolDefinitions();
    const snapshots = await BinaryManager.getToolSnapshots();
    for (const definition of definitions) {
      const snapshot = snapshots[definition.name];
      const factStatus = snapshot?.fact.status;
      const status: ToolInventoryEntry['status'] =
        factStatus === 'applied'
          ? 'ready'
          : factStatus === 'absent'
            ? 'not_installed'
            : 'unavailable';
      tools.push({
        name: definition.name,
        recipe: definition.tool,
        ...(snapshot?.version ? { version: snapshot.version } : {}),
        status,
      });
    }

    aiLogger.info(`[YunaCliTools:cli_list] 查询成功: tools=${tools.length}`);

    return toJsonResult({ tools });
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[YunaCliTools:cli_list] 查询失败: ${errorMsg}`);
    return toJsonResult({ error: errorMsg }, true);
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

  // info 注册 cli_search 工具（mise registry 名称模糊搜索，返回 cli_install 所需的 name/tool 配方）
  server.registerTool(
    CLI_SEARCH_TOOL_NAME,
    {
      description:
        '按可执行名称搜索 mise registry。返回结果中的 name 与 tool 字段可直接传给 cli_install。' +
        '若可信文档只给出生态安装命令,调用 cli_install 时直接翻译:' +
        '`npm install -g @scope/pkg` → `npm:@scope/pkg`;`pipx install pkg` → `pipx:pkg`;' +
        'GitHub Releases → `github:owner/repo`。禁止臆测可执行名。',
      inputSchema: cliSearchInputSchema,
    },
    async (args) => {
      try {
        const { query } = cliSearchInputSchema.parse(args ?? {});
        const results = await BinaryManager.searchRegistry(query);
        return toJsonResult(results);
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        aiLogger.error(`[YunaCliTools:cli_search] 查询失败: ${errorMsg}`);
        return toJsonResult({ error: errorMsg }, true);
      }
    },
  );

  // info 注册 cli_install 工具（同名同配方走覆盖安装；新工具先落自定义定义再触发安装）
  server.registerTool(
    CLI_INSTALL_TOOL_NAME,
    {
      description:
        '将 CLI 工具安装到应用托管的 mise 隔离环境。name/tool 请使用 cli_search 返回的结果,' +
        '或依据可信公开文档推导的精确可执行名与 mise 配方。该操作需要用户审批。',
      inputSchema: cliInstallInputSchema,
    },
    async (args) => {
      try {
        const definition = cliInstallInputSchema.parse(args ?? {});
        const custom = await BinaryManager.getToolDefinitions();
        const existing = custom.find((d) => d.name === definition.name);

        if (existing && existing.tool === definition.tool) {
          await BinaryManager.installByName(
            definition.name,
            definition.requestedVersion,
          );
        } else if (!existing) {
          await BinaryManager.addCustomTool({
            name: definition.name,
            tool: definition.tool,
            ...(definition.requestedVersion ? { requestedVersion: definition.requestedVersion } : {}),
          });
          await BinaryManager.installByName(definition.name);
        } else {
          // info 同名但配方变更：删除旧定义后重建（保证 recipe 唯一归属）
          await BinaryManager.removeCustomTool(definition.name);
          await BinaryManager.addCustomTool({
            name: definition.name,
            tool: definition.tool,
            ...(definition.requestedVersion ? { requestedVersion: definition.requestedVersion } : {}),
          });
          await BinaryManager.installByName(definition.name);
        }

        // info 安装后回读快照，向 AI 反馈最终状态（preset 未装时 ready=false 视为失败态）
        const snapshots = await BinaryManager.getToolSnapshots();
        const snapshot = snapshots[definition.name];
        const applied = snapshot?.fact.status === 'applied';
        return toJsonResult(
          { tool: { name: definition.name, version: snapshot?.version, status: applied ? 'ready' : 'unavailable' } },
          !applied,
        );
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        aiLogger.error(`[YunaCliTools:cli_install] 安装失败: ${errorMsg}`);
        return toJsonResult({ error: errorMsg }, true);
      }
    },
  );

  return server;
}
