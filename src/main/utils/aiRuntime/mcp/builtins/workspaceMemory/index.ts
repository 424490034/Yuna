// info 工作区记忆内置 MCP Server
// info 提供工具让 Agent 自主更新工作区记忆文件
// info update:覆盖写入 memory/FACT.md(持久知识)
// info append:追加到 memory/JOURNAL.jsonl(事件日志)
// info search:查询 JOURNAL.jsonl(按关键字或标签)

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { appendFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { readdir } from 'node:fs/promises';
import * as path from 'node:path';
import { aiLogger } from '../../../../logger';

// info 事件日志条目结构
interface JournalEntry {
  // info ISO 时间戳
  ts: string;
  // info 标签列表
  tags: string[];
  // info 条目文本
  text: string;
}

// info 大小写不敏感地在目录中查找文件
// info 优先精确匹配,未找到时按小写比较目录条目
async function resolveFileCaseInsensitive(dir: string, name: string): Promise<string> {
  const exact = path.join(dir, name);
  try {
    await stat(exact);
    return exact;
  } catch {
    // info 精确匹配未找到,继续尝试大小写不敏感匹配
  }

  try {
    const entries = await readdir(dir);
    const target = name.toLowerCase();
    const match = entries.find((e) => e.toLowerCase() === target);
    return match ? path.join(dir, match) : exact;
  } catch {
    return exact;
  }
}

// info 创建工作区记忆 server 实例
// info workspacePath 为工作区根目录,记忆文件存放在该目录下的 memory/ 子目录
export async function createWorkspaceMemoryServer(workspacePath: string): Promise<McpServer> {
  aiLogger.info(`[Builtin:WorkspaceMemory] 工作区记忆已初始化: ${workspacePath}`);

  const server = new McpServer(
    { name: 'agent-memory', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 记忆管理工具:更新 FACT.md / 追加 JOURNAL / 搜索 JOURNAL
  server.registerTool(
    'memory',
    {
      description:
        '管理当前工作区的跨会话持久记忆。action: "update" 覆盖写入 memory/FACT.md(持久知识,6个月以上仍重要的内容); "append" 追加到 memory/JOURNAL.jsonl(一次性事件、已完成任务、会话备注); "search" 查询 JOURNAL。写入 FACT.md 前先判断:6个月后这条信息还重要吗?不重要则用 append。',
      inputSchema: {
        action: z
          .enum(['update', 'append', 'search'])
          .describe('执行操作: update 覆盖 FACT.md, append 追加 JOURNAL 条目, search 查询 JOURNAL'),
        content: z
          .string()
          .optional()
          .describe('FACT.md 的完整 markdown 内容(update 必填)'),
        text: z
          .string()
          .optional()
          .describe('JOURNAL 条目文本(append 必填)'),
        tags: z
          .array(z.string())
          .optional()
          .describe('JOURNAL 条目标签列表(append 可选)'),
        query: z
          .string()
          .optional()
          .describe('搜索关键字,大小写不敏感的子串匹配(search 可选)'),
        tag: z
          .string()
          .optional()
          .describe('按标签过滤(search 可选)'),
        limit: z
          .number()
          .optional()
          .describe('最大返回条数,默认 20(search 可选)'),
      },
    },
    async (args) => {
      const action = args.action;
      try {
        if (action === 'update') {
          return await memoryUpdate(workspacePath, args);
        }
        if (action === 'append') {
          return await memoryAppend(workspacePath, args);
        }
        if (action === 'search') {
          return await memorySearch(workspacePath, args);
        }
        return {
          content: [{ type: 'text', text: `Error: 未知操作 "${action}",期望 update/append/search` }],
          isError: true,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        aiLogger.error(`[Builtin:WorkspaceMemory] 工具执行失败: ${action}`, { error: message });
        return {
          content: [{ type: 'text', text: `Error: ${message}` }],
          isError: true,
        };
      }
    },
  );

  return server;
}

// info 覆盖写入 memory/FACT.md(原子写入:临时文件 + rename)
async function memoryUpdate(
  workspacePath: string,
  args: { content?: string },
): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  const content = args.content;
  if (!content) {
    return {
      content: [{ type: 'text', text: "Error: update 操作需要 'content' 参数" }],
      isError: true,
    };
  }

  const memoryDir = path.join(workspacePath, 'memory');
  const factPath = await resolveFileCaseInsensitive(memoryDir, 'FACT.md');

  await mkdir(memoryDir, { recursive: true });

  // info 原子写入:先写临时文件,再 rename 覆盖目标文件
  const tmpPath = `${factPath}.${Date.now()}.tmp`;
  await writeFile(tmpPath, content, 'utf-8');
  await rename(tmpPath, factPath);

  aiLogger.info(`[Builtin:WorkspaceMemory] FACT.md 已更新,长度: ${content.length}`);
  return { content: [{ type: 'text', text: 'Memory updated.' }] };
}

// info 追加到 memory/JOURNAL.jsonl
async function memoryAppend(
  workspacePath: string,
  args: { text?: string; tags?: string[] },
): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  const text = args.text;
  if (!text) {
    return {
      content: [{ type: 'text', text: "Error: append 操作需要 'text' 参数" }],
      isError: true,
    };
  }

  // info 提取有效标签
  const tags: string[] = Array.isArray(args.tags)
    ? args.tags.filter((t): t is string => typeof t === 'string')
    : [];

  const memoryDir = path.join(workspacePath, 'memory');
  await mkdir(memoryDir, { recursive: true });

  const journalPath = await resolveFileCaseInsensitive(memoryDir, 'JOURNAL.jsonl');

  // info 构建日志条目并追加
  const entry: JournalEntry = {
    ts: new Date().toISOString(),
    tags,
    text,
  };

  await appendFile(journalPath, JSON.stringify(entry) + '\n', 'utf-8');

  aiLogger.info(`[Builtin:WorkspaceMemory] JOURNAL 条目已追加,标签: ${tags.join(',')}`);
  return { content: [{ type: 'text', text: `Journal entry added at ${entry.ts}.` }] };
}

// info 查询 memory/JOURNAL.jsonl
async function memorySearch(
  workspacePath: string,
  args: { query?: string; tag?: string; limit?: number },
): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean }> {
  const query = args.query ?? '';
  const tagFilter = args.tag ?? '';
  const limit = Math.max(1, args.limit ?? 20);

  const memoryDir = path.join(workspacePath, 'memory');
  const journalPath = await resolveFileCaseInsensitive(memoryDir, 'JOURNAL.jsonl');

  let fileContent: string;
  try {
    fileContent = await readFile(journalPath, 'utf-8');
  } catch (err) {
    const nodeError = err as NodeJS.ErrnoException;
    if (nodeError.code === 'ENOENT') {
      return { content: [{ type: 'text', text: 'No journal entries found.' }] };
    }
    throw new Error(`读取 JOURNAL 失败: ${journalPath}: ${nodeError.message}`);
  }

  const queryLower = query.toLowerCase();
  const tagLower = tagFilter.toLowerCase();
  const matches: JournalEntry[] = [];

  // info 逐行解析并过滤
  for (const line of fileContent.split('\n')) {
    if (!line.trim()) continue;
    let entry: JournalEntry;
    try {
      entry = JSON.parse(line) as JournalEntry;
    } catch {
      // info 跳过损坏的行
      continue;
    }
    // info 标签过滤
    if (tagFilter && !entry.tags?.some((t) => t.toLowerCase() === tagLower)) continue;
    // info 关键字过滤
    if (query && !entry.text.toLowerCase().includes(queryLower)) continue;
    matches.push(entry);
  }

  // info 返回最后 N 条,按时间倒序
  const result = matches.slice(-limit).reverse();

  if (result.length === 0) {
    return { content: [{ type: 'text', text: 'No matching journal entries found.' }] };
  }

  aiLogger.info(`[Builtin:WorkspaceMemory] JOURNAL 查询,关键字: ${query},标签: ${tagFilter},结果: ${result.length}`);
  return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
}
