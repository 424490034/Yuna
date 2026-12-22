/**
 * 克隆会话的文件工具：write_file 只能写输出目录；read_file 可读输出目录与被分析目标目录。
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ReToolInfo } from '../../../shared/localLlm/re';

// 单次写入上限
const MAX_WRITE_BYTES = 2 * 1024 * 1024;
// 单次读取默认与最大行数
const DEFAULT_READ_LINES = 400;
const MAX_READ_LINES = 2000;
// 读取的文件大小上限
const MAX_READ_BYTES = 4 * 1024 * 1024;

// 克隆会话专属工具定义
export function cloneToolDefs(): ReToolInfo[] {
  return [
    {
      serverId: 'builtin-clone',
      serverName: 'clone',
      name: 'write_file',
      description:
        "Write a text file in this clone session's output folder (and only there). Folders are created as needed. " +
        'Use a path relative to the output folder, e.g. "src/parser.c". An existing file is replaced, unless append is true.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path relative to the output folder (an absolute path inside it also works).' },
          content: { type: 'string', description: 'The text to write.' },
          append: { type: 'boolean', description: 'Add to the end of the file instead of replacing it (for writing a large file in parts).' },
        },
        required: ['path', 'content'],
      },
    },
    {
      serverId: 'builtin-clone',
      serverName: 'clone',
      name: 'read_file',
      description:
        "Read a text file in this clone session's output folder, or inside the analysed target's folder. " +
        'Relative paths are relative to the output folder. Long files are shown in parts: pass offset (first line, from 1) and limit.',
      inputSchema: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path, relative to the output folder or absolute.' },
          offset: { type: 'integer', description: 'First line to show, from 1 (default 1).' },
          limit: { type: 'integer', description: `Lines to show (default ${DEFAULT_READ_LINES}, at most ${MAX_READ_LINES}).` },
        },
        required: ['path'],
      },
    },
  ];
}

// 目标目录（文件目标取其所在目录）
async function targetDir(target: string): Promise<string> {
  const stat = await fs.stat(target).catch(() => null);
  return stat?.isDirectory() ? target : path.dirname(target);
}

// 路径是否位于目录内（含相等）
function inside(root: string, full: string): boolean {
  const rel = path.relative(path.resolve(root), path.resolve(full));
  return rel === '' || (!!rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

// 运行一次克隆工具
export async function runCloneTool(
  name: string,
  args: Record<string, unknown>,
  scope: { outputDir: string; target: string },
): Promise<{ text: string; isError: boolean }> {
  const fail = (text: string) => ({ text, isError: true });
  const out = path.resolve(scope.outputDir);
  const given = typeof args.path === 'string' ? args.path.trim() : '';
  if (!given) return fail('Give a path.');
  const full = path.resolve(out, given);
  if (name === 'write_file') {
    if (!inside(out, full)) return fail('That path is outside the clone output folder.');
    const content = typeof args.content === 'string' ? args.content : '';
    if (Buffer.byteLength(content, 'utf8') > MAX_WRITE_BYTES) {
      return fail(`The content is larger than ${MAX_WRITE_BYTES} bytes. Write it in parts with append.`);
    }
    try {
      await fs.mkdir(path.dirname(full), { recursive: true });
      if (args.append === true) await fs.appendFile(full, content, 'utf8');
      else await fs.writeFile(full, content, 'utf8');
      return { text: `Wrote ${path.relative(out, full)} (${Buffer.byteLength(content, 'utf8')} bytes).`, isError: false };
    } catch (error) {
      return fail(`Writing failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (name === 'read_file') {
    const roots = [out, await targetDir(scope.target)];
    if (!roots.some((root) => inside(root, full))) {
      return fail('That path is outside the output folder and the target folder.');
    }
    try {
      const stat = await fs.stat(full);
      if (!stat.isFile()) return fail('That is not a file.');
      if (stat.size > MAX_READ_BYTES) return fail('The file is too large to read here.');
      const text = await fs.readFile(full, 'utf8');
      const lines = text.split(/\r?\n/);
      const offset =
        typeof args.offset === 'number' && Number.isInteger(args.offset) && args.offset > 0 ? args.offset : 1;
      const limit =
        typeof args.limit === 'number' && Number.isInteger(args.limit) && args.limit > 0
          ? Math.min(MAX_READ_LINES, args.limit)
          : DEFAULT_READ_LINES;
      const slice = lines.slice(offset - 1, offset - 1 + limit);
      const shown = slice.map((line, i) => `${offset + i}: ${line}`).join('\n');
      const more = offset - 1 + slice.length < lines.length ? `\n[More lines follow: pass offset ${offset + slice.length}.]` : '';
      return { text: `${shown}${more}`, isError: false };
    } catch (error) {
      return fail(`Reading failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return fail(`未知工具：${name}`);
}
