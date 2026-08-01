// info AgentMemory 内置 MCP Server
// info 管理 Agent 的持久记忆:FACT.md(长期知识) + JOURNAL.jsonl(事件日志)
// info 对标 cherry-studio AgentMemoryServer,每个 Agent 独立实例

import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, readdir, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { aiLogger } from '../../../../logger';
import { assertAgentDataDirectory } from '../../../agents/agentDataDirectory';

// info 日志前缀
const LOG_PREFIX = '[AgentMemory]';

// info Windows 平台需要 O_NOFOLLOW,windows 无此常量则跳过
const isWin = process.platform === 'win32';

// info 追加 O_NOFOLLOW 标志(非 Windows 平台)
function withNoFollow(flags: number): number {
  return isWin ? flags : flags | constants.O_NOFOLLOW;
}

// info Journal 条目类型
interface JournalEntry {
  // info ISO 时间戳
  ts: string;
  // info 标签列表
  tags: string[];
  // info 条目文本
  text: string;
}

// info 大小写不敏感文件名解析
async function resolveFileCI(dir: string, name: string): Promise<string> {
  // info 先尝试精确匹配
  const exact = path.join(dir, name);
  try {
    const fileStat = await lstat(exact);
    if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
      throw new Error(`Agent memory file must be a real file: ${exact}`);
    }
    return exact;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }

  // info 精确匹配未找到,尝试大小写不敏感匹配
  try {
    const entries = await readdir(dir);
    const target = name.toLowerCase();
    const match = entries.find((e) => e.toLowerCase() === target);
    if (!match) return exact;
    const matchedPath = path.join(dir, match);
    const fileStat = await lstat(matchedPath);
    if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
      throw new Error(`Agent memory file must be a real file: ${matchedPath}`);
    }
    return matchedPath;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      aiLogger.warn(`${LOG_PREFIX} 读取目录异常`, { dir, error: (err as Error).message });
    }
    return exact;
  }
}

// info memory 工具定义
const MEMORY_TOOL = {
  name: 'memory',
  description:
    "管理 Agent 持久记忆。'update' 覆盖 memory/FACT.md(长期知识与决策)。" +
    "'append' 追加到 memory/JOURNAL.jsonl(一次性事件、已完成任务、会话笔记)。" +
    "'search' 查询 Journal。写入 FACT.md 前确认:6 个月后仍需吗?否则用 append。",
  inputSchema: {
    type: 'object' as const,
    properties: {
      action: {
        type: 'string' as const,
        enum: ['update', 'append', 'search'],
        description: "操作:'update' 覆盖 FACT.md,'append' 追加 JOURNAL 条目,'search' 查询 Journal",
      },
      content: {
        type: 'string' as const,
        description: 'FACT.md 的完整 Markdown 内容(update 必需)',
      },
      text: {
        type: 'string' as const,
        description: 'Journal 条目文本(append 必需)',
      },
      tags: {
        type: 'array' as const,
        items: { type: 'string' as const },
        description: 'Journal 条目标签(append 可选)',
      },
      query: {
        type: 'string' as const,
        description: '搜索查询(大小写不敏感子串匹配,search)',
      },
      tag: {
        type: 'string' as const,
        description: '按标签过滤(search 可选)',
      },
      limit: {
        type: 'integer' as const,
        description: '最大返回条数(默认 20,search)',
      },
    },
    required: ['action'],
  },
};

// info AgentMemoryServer 类
export class AgentMemoryServer {
  // info MCP Server 实例
  public mcpServer: McpServer;
  // info Agent ID
  private agentId: string;
  // info Agent 数据根目录
  private agentsDataRoot: string;

  constructor(agentId: string, agentsDataRoot: string) {
    this.agentId = agentId;
    this.agentsDataRoot = agentsDataRoot;
    this.mcpServer = new McpServer(
      { name: 'agent-memory', version: '1.0.0' },
      { capabilities: { tools: {} } },
    );
    this.setupHandlers();
  }

  // info 注册 MCP 请求处理器
  private setupHandlers(): void {
    this.mcpServer.server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [MEMORY_TOOL],
    }));

    this.mcpServer.server.setRequestHandler(
      CallToolRequestSchema,
      async (request) => {
        const toolName = request.params.name;
        const args = (request.params.arguments ?? {}) as Record<string, unknown>;

        try {
          if (toolName !== 'memory') {
            throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${toolName}`);
          }
          const action = args.action as string;
          switch (action) {
            case 'update':
              return await this.memoryUpdate(args);
            case 'append':
              return await this.memoryAppend(args);
            case 'search':
              return await this.memorySearch(args);
            default:
              throw new McpError(
                ErrorCode.InvalidParams,
                `Unknown action "${action}", expected update/append/search`,
              );
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          aiLogger.error(`${LOG_PREFIX} 工具调用失败: ${toolName}`, {
            agentId: this.agentId,
            error: message,
          });
          return {
            content: [{ type: 'text' as const, text: `Error: ${message}` }],
            isError: true,
          };
        }
      },
    );
  }

  // info 获取并验证 Agent 数据目录路径
  private async getAgentDataPath(): Promise<string> {
    return assertAgentDataDirectory(this.agentsDataRoot, this.agentId);
  }

  // info 验证 memory 子目录存在且为真实目录
  private async assertMemoryDirectory(): Promise<string> {
    const agentDataPath = await this.getAgentDataPath();
    const memoryDir = path.join(agentDataPath, 'memory');
    const memoryStat = await lstat(memoryDir);
    if (!memoryStat.isDirectory() || memoryStat.isSymbolicLink()) {
      throw new Error(`Agent memory directory must be a real directory: ${memoryDir}`);
    }
    return memoryDir;
  }

  // info 验证文件为真实文件或不存在
  private async assertRegularFileOrMissing(filePath: string): Promise<void> {
    try {
      const fileStat = await lstat(filePath);
      if (!fileStat.isFile() || fileStat.isSymbolicLink()) {
        throw new Error(`Agent memory file must be a real file: ${filePath}`);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  // info memoryUpdate:覆盖 FACT.md(原子写入)
  private async memoryUpdate(args: Record<string, unknown>) {
    const content = args.content as string | undefined;
    if (!content) {
      throw new McpError(ErrorCode.InvalidParams, "'content' is required for update action");
    }

    const memoryDir = await this.assertMemoryDirectory();
    const factPath = await resolveFileCI(memoryDir, 'FACT.md');
    await this.assertRegularFileOrMissing(factPath);

    // info 原子写入:临时文件 + rename
    const tmpPath = path.join(memoryDir, `.FACT.md.${randomUUID()}.tmp`);
    const handle = await open(tmpPath, 'wx', 0o600);
    try {
      await handle.writeFile(content, 'utf-8');
      await handle.close();
      // info 重命名前再次验证目录未被篡改
      await this.assertMemoryDirectory();
      await this.assertRegularFileOrMissing(factPath);
      await rename(tmpPath, factPath);
    } catch (error) {
      await handle.close().catch(() => undefined);
      await unlink(tmpPath).catch(() => undefined);
      throw error;
    }

    aiLogger.info(`${LOG_PREFIX} FACT.md 已更新`, {
      agentId: this.agentId,
      length: content.length,
    });
    return {
      content: [{ type: 'text' as const, text: 'Memory updated.' }],
    };
  }

  // info memoryAppend:追加 JOURNAL.jsonl
  private async memoryAppend(args: Record<string, unknown>) {
    const text = args.text as string | undefined;
    if (!text) {
      throw new McpError(ErrorCode.InvalidParams, "'text' is required for append action");
    }

    // info 提取 tags 数组
    const tags: string[] = [];
    const rawTags = args.tags;
    if (Array.isArray(rawTags)) {
      for (const item of rawTags) {
        if (typeof item === 'string') tags.push(item);
      }
    }

    const memoryDir = await this.assertMemoryDirectory();
    const journalPath = await resolveFileCI(memoryDir, 'JOURNAL.jsonl');
    await this.assertRegularFileOrMissing(journalPath);

    const entry: JournalEntry = {
      ts: new Date().toISOString(),
      tags,
      text,
    };

    const handle = await open(
      journalPath,
      withNoFollow(constants.O_APPEND | constants.O_CREAT | constants.O_WRONLY),
      0o600,
    );
    try {
      const fileStat = await handle.stat();
      if (!fileStat.isFile()) {
        throw new Error(`Agent journal must be a regular file: ${journalPath}`);
      }
      await handle.appendFile(JSON.stringify(entry) + '\n', 'utf-8');
    } finally {
      await handle.close();
    }

    aiLogger.info(`${LOG_PREFIX} Journal 条目已追加`, {
      agentId: this.agentId,
      tags,
    });
    return {
      content: [{ type: 'text' as const, text: `Journal entry added at ${entry.ts}.` }],
    };
  }

  // info memorySearch:搜索 JOURNAL.jsonl
  private async memorySearch(args: Record<string, unknown>) {
    const query = (args.query as string) ?? '';
    const tagFilter = (args.tag as string) ?? '';
    const limit = Math.max(1, parseInt((args.limit as string) ?? '20', 10) || 20);

    const memoryDir = await this.assertMemoryDirectory();
    const journalPath = await resolveFileCI(memoryDir, 'JOURNAL.jsonl');

    let fileContent: string;
    try {
      const handle = await open(journalPath, withNoFollow(constants.O_RDONLY));
      try {
        const fileStat = await handle.stat();
        if (!fileStat.isFile()) {
          throw new Error(`Agent journal must be a regular file: ${journalPath}`);
        }
        fileContent = await handle.readFile('utf-8');
      } finally {
        await handle.close();
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return { content: [{ type: 'text' as const, text: 'No journal entries found.' }] };
      }
      throw new Error(
        `Failed to read journal at ${journalPath}: ${(err as Error).message}`,
      );
    }

    const queryLower = query.toLowerCase();
    const tagLower = tagFilter.toLowerCase();
    const matches: JournalEntry[] = [];

    for (const line of fileContent.split('\n')) {
      if (!line.trim()) continue;
      let entry: JournalEntry;
      try {
        entry = JSON.parse(line);
      } catch {
        aiLogger.warn(`${LOG_PREFIX} 跳过损坏的 Journal 行`, {
          journalPath,
          line: line.substring(0, 100),
        });
        continue;
      }
      if (tagFilter && !entry.tags?.some((t) => t.toLowerCase() === tagLower)) continue;
      if (query && !entry.text.toLowerCase().includes(queryLower)) continue;
      matches.push(entry);
    }

    // info 返回最后 N 条,倒序排列
    const result = matches.slice(-limit).reverse();

    if (result.length === 0) {
      return {
        content: [{ type: 'text' as const, text: 'No matching journal entries found.' }],
      };
    }

    aiLogger.info(`${LOG_PREFIX} Journal 搜索完成`, {
      agentId: this.agentId,
      query,
      tag: tagFilter,
      resultCount: result.length,
    });
    return {
      content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }],
    };
  }
}

// info 工厂函数:创建 AgentMemory MCP Server 实例
export function createAgentMemoryServer(
  agentId: string,
  agentsDataRoot: string,
): McpServer {
  const server = new AgentMemoryServer(agentId, agentsDataRoot);
  return server.mcpServer;
}