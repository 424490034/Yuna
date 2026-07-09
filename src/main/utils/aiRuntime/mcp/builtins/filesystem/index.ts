// info Filesystem 内置 MCP Server
// info 提供文件读写/编辑/删除/列表/glob/grep,含路径安全校验
// info 读操作(ls/read/glob)自动批准,写/编辑/删除强制审批

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { aiLogger } from '../../../../logger';
import { validatePath } from './pathSafety';
import { grepFiles } from './grep';

// info 默认读取行数上限
const DEFAULT_READ_LIMIT = 2000;

// info 工厂参数
export interface FilesystemServerOptions {
  // info 允许访问的根目录列表
  allowedRoots: string[];
}

// info 创建 Filesystem server 实例
export function createFilesystemServer(opts: FilesystemServerOptions): McpServer {
  const allowedRoots = opts.allowedRoots;

  const server = new McpServer(
    { name: 'filesystem', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info read:读取文件内容(带行号,默认前 2000 行)
  server.registerTool(
    'read',
    {
      description: '读取文件内容并按行号返回。默认返回前 2000 行。',
      inputSchema: {
        path: z.string().describe('文件路径(支持 ~ 家目录)'),
        offset: z.number().int().min(0).optional().describe('起始行号(从 0 开始)'),
        limit: z.number().int().min(1).optional().describe('读取行数上限'),
      },
    },
    async (args) => {
      try {
        const filePath = await validatePath(args.path, allowedRoots);
        const content = await fs.readFile(filePath, 'utf-8');
        const lines = content.split('\n');
        const offset = args.offset ?? 0;
        const limit = args.limit ?? DEFAULT_READ_LIMIT;
        const slice = lines.slice(offset, offset + limit);
        const numbered = slice.map((line, idx) => `${offset + idx + 1}: ${line}`).join('\n');
        return { content: [{ type: 'text', text: numbered }] };
      } catch (err) {
        return errorResult(err, 'read');
      }
    },
  );

  // info write:写入/覆盖文件
  server.registerTool(
    'write',
    {
      description: '写入或覆盖文件(自动创建父目录)。',
      inputSchema: {
        path: z.string().describe('文件路径'),
        content: z.string().describe('文件内容'),
      },
    },
    async (args) => {
      try {
        const filePath = await validatePath(args.path, allowedRoots);
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        await fs.writeFile(filePath, args.content, 'utf-8');
        return { content: [{ type: 'text', text: `已写入: ${filePath}` }] };
      } catch (err) {
        return errorResult(err, 'write');
      }
    },
  );

  // info edit:精确替换(支持 replace_all)
  server.registerTool(
    'edit',
    {
      description: '编辑文件:将首次匹配的 find 替换为 replace(replace_all=true 替换全部)。',
      inputSchema: {
        path: z.string().describe('文件路径'),
        find: z.string().describe('待查找的文本(精确匹配)'),
        replace: z.string().describe('替换文本'),
        replace_all: z.boolean().optional().describe('是否替换全部匹配(默认仅首个)'),
      },
    },
    async (args) => {
      try {
        // info find 不能为空字符串(否则 split/join 会逐字符插入导致文件膨胀)
        if (args.find === '') {
          return { content: [{ type: 'text', text: 'find 不能为空字符串' }], isError: true };
        }
        const filePath = await validatePath(args.path, allowedRoots);
        const content = await fs.readFile(filePath, 'utf-8');
        if (!content.includes(args.find)) {
          return { content: [{ type: 'text', text: '未找到匹配内容' }], isError: true };
        }
        const updated = args.replace_all
          ? content.split(args.find).join(args.replace)
          : content.replace(args.find, args.replace);
        await fs.writeFile(filePath, updated, 'utf-8');
        return { content: [{ type: 'text', text: `已编辑: ${filePath}` }] };
      } catch (err) {
        return errorResult(err, 'edit');
      }
    },
  );

  // info delete:删除文件或空目录
  server.registerTool(
    'delete',
    {
      description: '删除文件或空目录。',
      inputSchema: {
        path: z.string().describe('待删除路径'),
      },
    },
    async (args) => {
      try {
        const filePath = await validatePath(args.path, allowedRoots);
        const stat = await fs.stat(filePath);
        if (stat.isDirectory()) {
          await fs.rmdir(filePath);
        } else {
          await fs.unlink(filePath);
        }
        return { content: [{ type: 'text', text: `已删除: ${filePath}` }] };
      } catch (err) {
        return errorResult(err, 'delete');
      }
    },
  );

  // info ls:列目录
  server.registerTool(
    'ls',
    {
      description: '列出目录下的文件与子目录。',
      inputSchema: {
        path: z.string().describe('目录路径'),
      },
    },
    async (args) => {
      try {
        const dirPath = await validatePath(args.path, allowedRoots);
        const entries = await fs.readdir(dirPath, { withFileTypes: true });
        const result = entries.map((entry) => ({
          name: entry.name,
          type: entry.isDirectory() ? 'directory' : 'file',
        }));
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      } catch (err) {
        return errorResult(err, 'ls');
      }
    },
  );

  // info glob:按 glob 模式查找文件
  server.registerTool(
    'glob',
    {
      description: '按 glob 模式(如 **/*.ts)查找匹配的文件。',
      inputSchema: {
        pattern: z.string().describe('glob 模式'),
        path: z.string().optional().describe('搜索根目录(默认首个允许目录)'),
      },
    },
    async (args) => {
      try {
        const rootDir = await resolveRootDir(args.path, allowedRoots);
        const files = await globMatch(rootDir, args.pattern);
        return { content: [{ type: 'text', text: JSON.stringify(files, null, 2) }] };
      } catch (err) {
        return errorResult(err, 'glob');
      }
    },
  );

  // info grep:内容正则搜索
  server.registerTool(
    'grep',
    {
      description: '在目录下递归搜索匹配正则的文件内容。',
      inputSchema: {
        pattern: z.string().describe('正则表达式'),
        path: z.string().optional().describe('搜索根目录(默认首个允许目录)'),
        caseInsensitive: z.boolean().optional().describe('是否忽略大小写'),
      },
    },
    async (args) => {
      try {
        const rootDir = await resolveRootDir(args.path, allowedRoots);
        const matches = await grepFiles(args.pattern, rootDir, allowedRoots, {
          caseInsensitive: args.caseInsensitive,
        });
        return { content: [{ type: 'text', text: JSON.stringify(matches, null, 2) }] };
      } catch (err) {
        return errorResult(err, 'grep');
      }
    },
  );

  return server;
}

// info 解析搜索根目录:指定路径走校验,否则用首个允许目录
async function resolveRootDir(
  requestedPath: string | undefined,
  allowedRoots: string[],
): Promise<string> {
  if (requestedPath) {
    return validatePath(requestedPath, allowedRoots);
  }
  const first = allowedRoots[0];
  if (!first) {
    throw new Error('未配置允许访问的目录,请在内置设置中配置 filesystem 允许目录');
  }
  return validatePath(first, allowedRoots);
}

// info 错误统一处理(返回标准 CallToolResult)
function errorResult(err: unknown, tool: string): CallToolResult {
  const message = err instanceof Error ? err.message : String(err);
  aiLogger.error(`[Builtin:Filesystem] ${tool} 失败: ${message}`);
  return { content: [{ type: 'text', text: message }], isError: true };
}

// info glob 匹配(递归遍历 + minimatch 标准 glob 语义)
async function globMatch(rootDir: string, pattern: string): Promise<string[]> {
  const results: string[] = [];
  // info 动态导入 minimatch(已装),使用标准 glob 匹配
  const mm = await import('minimatch');
  const matcher = new mm.Minimatch(pattern, { dot: false });

  async function walk(dir: string): Promise<void> {
    let entries: import('node:fs').Dirent[];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relativePath = path.relative(rootDir, fullPath);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (matcher.match(relativePath) || matcher.match(entry.name)) {
        results.push(relativePath);
      }
    }
  }

  await walk(rootDir);
  return results;
}

