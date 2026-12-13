// info eval 写入日志采集：解析钩子追加的路径，去重并换算为仓库相对路径
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

// info 应排除的批量写入目录名（与钩子侧保持一致）
const SKIPPED_SEGMENTS = new Set([
  '.git',
  '.jj',
  '__pycache__',
  'node_modules',
  'site-packages',
  'dist-packages',
]);

// info 路径是否落在待排除目录内
function isSkipped(absolute: string): boolean {
  return absolute.split(/[\\/]+/).some((segment) => SKIPPED_SEGMENTS.has(segment));
}

// info 解析日志文本为去重后的绝对路径（跳过空行与坏行）
export function parseEvalTouchLog(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const key = process.platform === 'win32' ? trimmed.toLowerCase() : trimmed;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

// info 读取日志文件的绝对路径集合（文件缺失返回空）
export async function readEvalTouchLog(logFile: string): Promise<string[]> {
  try {
    const text = await fs.readFile(logFile, 'utf-8');
    return parseEvalTouchLog(text);
  } catch {
    return [];
  }
}

// info 把绝对路径换算为 root 内的相对路径（root 外/自身/排除目录丢弃）
export function toRepoRelativeTouched(root: string, absolutePaths: readonly string[]): string[] {
  const normalizedRoot = path.resolve(root);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const absolute of absolutePaths) {
    const resolved = path.resolve(absolute);
    const relative = path.relative(normalizedRoot, resolved);
    if (relative.length === 0 || relative.startsWith('..') || path.isAbsolute(relative)) {
      continue;
    }
    if (isSkipped(resolved)) {
      continue;
    }
    const posix = relative.split(path.sep).join('/');
    if (seen.has(posix)) {
      continue;
    }
    seen.add(posix);
    result.push(posix);
  }
  return result.sort((left, right) => left.localeCompare(right));
}

// info 采集一次会话的 eval 被改文件（仓库相对路径）
export async function collectEvalTouchedFiles(root: string, logFile: string): Promise<string[]> {
  const absolute = await readEvalTouchLog(logFile);
  return toRepoRelativeTouched(root, absolute);
}
