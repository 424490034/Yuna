/**
 * grepToolNotesCore — 统一组装 grep 工具结果末尾提示的纯核心（无 IO）。
 *
 * 契约：
 * - 每条提示以 `\n` 开头，直接拼在结果正文之后；
 * - 按固定顺序拼接：超大文件 → 缺失路径 → 文件数上限 → 命中额度 → 每文件上限 → 超时 → 分页；
 * - 无任何提示时返回空字符串。
 */

import type { RgSearchRunStats } from '../../../../nodeServer/server/ideAsync/searchRgCore';

import type { GrepSelection } from './grepRgSelectCore';

import { GREP_RG_PER_FILE_MULTI, GREP_RG_PER_FILE_SINGLE } from './grepRgSelectCore';

import { formatBinaryMatchNote } from './grepBinaryCore';

/** 每文件上限提示最多列出的路径数 */
const MAX_LISTED_CAPPED_FILES = 5;

/** 组装提示所需输入 */
export interface GrepNotesInput {
  /** 各根目录的 rg 运行遥测 */
  rootStats: readonly RgSearchRunStats[];
  /** 搜索阶段是否超时 */
  timedOut: boolean;
  /** 结果收尾阶段是否超时 */
  finalizeTimedOut: boolean;
  /** 搜索阶段超时阈值（毫秒） */
  timeoutMs: number;
  /** 收尾阶段超时阈值（毫秒） */
  finalizeTimeoutMs: number;
  /** 文件数上限 */
  maxFilesScanned: number;
  /** 是否为多文件 scope */
  isMultiScope: boolean;
  /** 分组选样结果 */
  selection: GrepSelection;
  /** 是否存在命中 */
  hasMatches: boolean;
  /** 因超过 4MB 只搜索了前段的文件路径 */
  oversizedTargets?: readonly string[];
  /** 不存在而被跳过的路径 */
  missingPaths?: readonly string[];
  /** 目录扫描时探测到内容匹配的二进制文件（相对路径） */
  binaryMatches?: readonly string[];
}

/**
 * 格式化被每文件上限裁剪的文件路径列表：最多列前 5 个，超出部分以 and N more file(s) 收尾。
 * @param paths 被裁剪的文件路径
 */
export function formatCappedFiles(paths: readonly string[]): string {
  // 前 5 个路径的逗号列表
  const listed = paths.slice(0, MAX_LISTED_CAPPED_FILES).join(', ');

  // 超出 5 个的剩余数量
  const rest = paths.length - MAX_LISTED_CAPPED_FILES;

  // 无剩余时只返回逗号列表
  if (rest <= 0) {
    return listed;
  }

  // 剩余 1 个用单数，其余用复数
  const unit = rest === 1 ? 'file' : 'files';

  return `${listed} and ${rest} more ${unit}`;
}

/**
 * 组装 grep 结果末尾的全部提示（按固定顺序）。
 * @param input 提示组装输入
 */
export function buildGrepNotes(input: GrepNotesInput): string {
  // 各段提示按顺序累积
  const notes: string[] = [];

  // 超大文件：仅在有命中且存在被部分覆盖的文件时提示
  if (input.hasMatches && input.oversizedTargets && input.oversizedTargets.length > 0) {
    notes.push(`\n(Searched only the first 4MB of large files: ${input.oversizedTargets.join(', ')})`);
  }

  // 缺失路径：被跳过的不存在路径
  if (input.missingPaths && input.missingPaths.length > 0) {
    notes.push(`\n(Skipped missing paths: ${input.missingPaths.join(', ')})`);
  }

  // 二进制命中：目录扫描默认跳过，列出探测到匹配的文件供显式点名重搜
  if (input.binaryMatches && input.binaryMatches.length > 0) {
    notes.push(formatBinaryMatchNote(input.binaryMatches));
  }

  // 文件数上限：任一根因文件数上限中止时提示结果不完整
  if (input.rootStats.some((s) => s.filesCapped)) {
    notes.push(`\n(scan stopped after ${input.maxFilesScanned} files — results are INCOMPLETE; narrow paths)`);
  }

  // 命中额度截断：只统计「命中截断且非文件数上限中止」的根，取最大命中数
  let hitLimit = 0;

  for (const s of input.rootStats) {
    // 命中额度截断且未因文件数上限中止的根才计入
    if (s.truncated && !s.filesCapped && s.hitCount > hitLimit) {
      hitLimit = s.hitCount;
    }
  }

  if (hitLimit > 0) {
    notes.push(`\n(match limit reached at ${hitLimit} hits — results are INCOMPLETE, not proof of absence; narrow the pattern or paths)`);
  }

  // 每文件上限：筛出保留命中数（不含上下文行）少于观测总数的文件
  const cappedFiles = input.selection.files.filter(
    (f) => f.matches.filter((m) => m.isContext !== true).length < f.count,
  );

  if (cappedFiles.length > 0) {
    // 被裁剪文件的路径列表
    const cappedPaths = cappedFiles.map((f) => f.path);

    if (input.isMultiScope) {
      notes.push(
        `\nMore than ${GREP_RG_PER_FILE_MULTI} matches in ${formatCappedFiles(cappedPaths)}; grep keeps the first ${GREP_RG_PER_FILE_MULTI} per file when searching several. Search one file alone for up to ${GREP_RG_PER_FILE_SINGLE}.`,
      );
    } else {
      notes.push(
        `\nMore than ${GREP_RG_PER_FILE_SINGLE} matches; grep keeps the first ${GREP_RG_PER_FILE_SINGLE} in a file. Add a line range (path:N-M) or narrow the pattern for the rest.`,
      );
    }
  }

  // 超时：搜索超时与收尾超时互斥，搜索超时优先
  if (input.timedOut) {
    notes.push(`\n(scan timed out after ${Math.round(input.timeoutMs / 1000)}s — results are INCOMPLETE, not proof of absence; narrow paths/pattern)`);
  } else if (input.finalizeTimedOut) {
    notes.push(`\n(result delivery timed out after ${Math.round(input.finalizeTimeoutMs / 1000)}s — results are INCOMPLETE, not proof of absence)`);
  }

  // 分页：仍有未展示文件时提示翻页方式（每文件上限截断不代表还有下一页）
  if (input.selection.nextSkip < input.selection.totalFiles) {
    const first = input.selection.nextSkip - input.selection.files.length + 1;
    notes.push(
      `\n\nShowing files ${first}-${input.selection.nextSkip} of ${input.selection.totalFiles}. Use skip=${input.selection.nextSkip} for the next page, or narrow paths/pattern.`,
    );
  }

  // 无任何提示时返回空字符串
  return notes.join('');
}
