// info grep 工具:基于 node fs 递归 + RegExp 的内容搜索(无 ripgrep 依赖)
// info 含递归深度限制、符号链接跳过、二进制文件跳过、正则合法性校验

import { promises as fs } from 'node:fs';
import path from 'node:path';
import { validatePath } from './pathSafety';

// info 默认排除目录
const EXCLUDED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  '.next',
  'out',
  'coverage',
  '.cache',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  'Pods',
]);

// info 最大匹配数
const MAX_GREP_MATCHES = 100;
// info 最大递归深度(防栈溢出)
const MAX_DEPTH = 20;
// info 跳过超过此大小的文件(字节)
const MAX_FILE_SIZE = 5 * 1024 * 1024;

// info grep 结果条目
export interface GrepMatch {
  // info 文件相对路径
  file: string;
  // info 行号
  line: number;
  // info 匹配行内容
  content: string;
}

// info 构建并校验正则(非法正则抛出明确错误)
function buildRegex(
  pattern: string,
  caseInsensitive?: boolean,
): RegExp {
  const flags = caseInsensitive ? 'gim' : 'gm';
  try {
    return new RegExp(pattern, flags);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(`正则表达式无效: ${message}`);
  }
}

// info 判断是否为二进制文件(前 8KB 含 \0 视为二进制)
function isBinaryContent(content: string): boolean {
  return content.slice(0, 8192).includes('\0');
}

// info 在目录下递归搜索匹配 pattern 的行
export async function grepFiles(
  pattern: string,
  rootDir: string,
  allowedRoots: string[],
  options: { caseInsensitive?: boolean; maxResults?: number } = {},
): Promise<GrepMatch[]> {
  const validatedRoot = await validatePath(rootDir, allowedRoots);
  const regex = buildRegex(pattern, options.caseInsensitive);
  const maxResults = options.maxResults ?? MAX_GREP_MATCHES;
  const matches: GrepMatch[] = [];

  await walk(validatedRoot, 0, regex, matches, maxResults, validatedRoot);
  return matches;
}

// info 递归遍历目录
async function walk(
  dir: string,
  depth: number,
  regex: RegExp,
  matches: GrepMatch[],
  maxResults: number,
  validatedRoot: string,
): Promise<void> {
  // info 超过深度或已达上限则停止
  if (depth > MAX_DEPTH || matches.length >= maxResults) {
    return;
  }

  let entries: import('node:fs').Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (matches.length >= maxResults) {
      return;
    }

    const fullPath = path.join(dir, entry.name);

    // info 跳过符号链接(防目录循环与逃逸)
    if (entry.isSymbolicLink()) {
      continue;
    }

    if (entry.isDirectory()) {
      if (EXCLUDED_DIRS.has(entry.name) || entry.name.startsWith('.')) {
        continue;
      }
      await walk(fullPath, depth + 1, regex, matches, maxResults, validatedRoot);
    } else if (entry.isFile()) {
      await searchFile(fullPath, regex, matches, maxResults, validatedRoot);
    }
  }
}

// info 在单个文件内搜索
async function searchFile(
  filePath: string,
  regex: RegExp,
  matches: GrepMatch[],
  maxResults: number,
  validatedRoot: string,
): Promise<void> {
  let stat: import('node:fs').Stats;
  try {
    stat = await fs.stat(filePath);
  } catch {
    return;
  }
  // info 跳过大文件
  if (stat.size > MAX_FILE_SIZE) {
    return;
  }

  let content: string;
  try {
    content = await fs.readFile(filePath, 'utf-8');
  } catch {
    return;
  }

  // info 跳过二进制文件
  if (isBinaryContent(content)) {
    return;
  }

  const lines = content.split('\n');
  const relativePath = path.relative(validatedRoot, filePath);
  for (let i = 0; i < lines.length; i++) {
    if (matches.length >= maxResults) {
      return;
    }
    // info 重置 lastIndex(g 全局标志复用)
    regex.lastIndex = 0;
    if (regex.test(lines[i])) {
      matches.push({ file: relativePath, line: i + 1, content: lines[i] });
    }
  }
}

