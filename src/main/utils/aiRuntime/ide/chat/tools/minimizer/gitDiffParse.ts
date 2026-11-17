/**
 * minimizerGitDiffParse — 统一 diff 解析
 *
 * 解析文件头、模式变更、重命名、二进制标记与 `@@` 片段；
 * 路径、片段头与变更行作为锚点保留。
 */

import { splitLines, truncateLine } from './primitives';

/** 单个文件的 diff 汇总 */
export interface DiffFile {
  /** 新路径 */
  path: string;
  /** 新增行数 */
  added: number;
  /** 删除行数 */
  removed: number;
  /** 是否二进制 */
  binary: boolean;
  /** 重命名前路径 */
  renamedFrom?: string;
  /** 重命名后路径 */
  renamedTo?: string;
  /** 旧模式 */
  oldMode?: string;
  /** 新模式 */
  newMode?: string;
  /** 片段 */
  hunks: DiffHunk[];
}

/** 单个片段 */
export interface DiffHunk {
  /** 片段头 */
  header: string;
  /** 变更行 */
  lines: string[];
}

/** `--stat` 汇总条目 */
export interface StatEntry {
  /** 条目路径 */
  path: string;
  /** 变更行数 */
  changed: number;
  /** 是否二进制 */
  binary: boolean;
  /** 是否纯重命名 */
  renamed: boolean;
}

/** 单片段保留的变更行上限 */
export const HUNK_LINE_LIMIT = 6;

/**
 * 从 `diff --git` 头解析新路径。
 * @param line 头行
 * @returns 新路径或 undefined
 */
function parseDiffHeaderPath(line: string): string | undefined {
  const rest = line.slice('diff --git '.length).trim();
  const parts = rest.split(/\s+/);
  const candidate = parts[parts.length - 1];
  if (!candidate) {
    return undefined;
  }
  return candidate.startsWith('b/') ? candidate.slice(2) : candidate;
}

/**
 * 解析统一 diff 的文件与片段。
 * @param input 原始文本
 * @returns 文件列表
 */
export function parseFiles(input: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | undefined;
  let hunk: DiffHunk | undefined;
  const flushHunk = (): void => {
    if (hunk && current) {
      current.hunks.push(hunk);
    }
    hunk = undefined;
  };
  const pushCurrent = (): void => {
    flushHunk();
    if (current) {
      files.push(current);
    }
    current = undefined;
  };
  for (const raw of splitLines(input)) {
    if (raw.startsWith('diff --git ')) {
      pushCurrent();
      current = {
        path: parseDiffHeaderPath(raw) ?? '(unknown)',
        added: 0,
        removed: 0,
        binary: false,
        hunks: [],
      };
      continue;
    }
    if (!current) {
      continue;
    }
    if (raw.startsWith('old mode ')) {
      current.oldMode = raw.slice('old mode '.length).trim();
      continue;
    }
    if (raw.startsWith('new mode ')) {
      current.newMode = raw.slice('new mode '.length).trim();
      continue;
    }
    if (raw.startsWith('rename from ')) {
      current.renamedFrom = raw.slice('rename from '.length).trim();
      continue;
    }
    if (raw.startsWith('rename to ')) {
      current.renamedTo = raw.slice('rename to '.length).trim();
      current.path = current.renamedTo;
      continue;
    }
    if (raw.startsWith('Binary files ') || raw === 'GIT binary patch') {
      current.binary = true;
      continue;
    }
    if (raw.startsWith('@@')) {
      flushHunk();
      hunk = { header: raw, lines: [] };
      continue;
    }
    if (raw.startsWith('+++ ') || raw.startsWith('--- ')) {
      continue;
    }
    if (raw.startsWith('+')) {
      current.added += 1;
      if (hunk && hunk.lines.length < HUNK_LINE_LIMIT) {
        hunk.lines.push(truncateLine(raw, 160));
      }
      continue;
    }
    if (raw.startsWith('-')) {
      current.removed += 1;
      if (hunk && hunk.lines.length < HUNK_LINE_LIMIT) {
        hunk.lines.push(truncateLine(raw, 160));
      }
    }
  }
  pushCurrent();
  return files;
}

/**
 * 构造变更条。
 * @param added 新增行数
 * @param removed 删除行数
 * @returns 条字符串
 */
export function diffBar(added: number, removed: number): string {
  const total = added + removed;
  if (total === 0) {
    return '';
  }
  const width = Math.min(Math.max(total, 1), 24);
  const plus = Math.ceil((added * width) / total);
  return `${'+'.repeat(plus)}${'-'.repeat(width - plus)}`;
}

/**
 * 解析 `--stat` 总行。
 * @param line 行
 * @returns 文件数/新增/删除
 */
export function parseStatSummary(
  line: string,
): { files: number; added: number; removed: number } | undefined {
  const match = /(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/.exec(line);
  if (!match) {
    return undefined;
  }
  return {
    files: Number(match[1]),
    added: Number(match[2] ?? 0),
    removed: Number(match[3] ?? 0),
  };
}
