/**
 * minimizerGitDiff — git diff / show 输出压缩
 *
 * 统计覆盖普通行变更、二进制（Bin）、纯重命名与模式变更；
 * 路径、文件头、`@@` 片段头与变更行锚点保留，超限时给出显式省略计数。
 */

import {
  diffBar,
  parseFiles,
  parseStatSummary,
  type StatEntry,
} from './gitDiffParse';
import { splitLines, truncateLine } from './primitives';

/** 文件统计上限 */
const STAT_FILE_LIMIT = 20;
/** 片段保留文件上限 */
const HUNK_FILE_LIMIT = 12;
/** 单文件片段上限 */
const HUNK_LIMIT = 8;

/**
 * 压缩 `git diff --stat` 输出。
 * @param input 原始文本
 * @returns 压缩文本
 */
export function condenseDiffStat(input: string): string {
  const entries: StatEntry[] = [];
  let summary: { files: number; added: number; removed: number } | undefined;
  let modeChanges = 0;
  for (const raw of splitLines(input)) {
    const trimmed = raw.trim();
    if (trimmed === '') {
      continue;
    }
    const parsedSummary = parseStatSummary(trimmed);
    if (parsedSummary) {
      summary = parsedSummary;
      continue;
    }
    if (/^(?:old mode|new mode) /.test(trimmed)) {
      modeChanges += 1;
      continue;
    }
    const separator = trimmed.indexOf(' | ');
    if (separator < 0) {
      continue;
    }
    const path = trimmed.slice(0, separator).trim();
    const stat = trimmed.slice(separator + 3).trim();
    const binary = /^Bin\b/.test(stat);
    const changed = binary ? 0 : Number.parseInt(stat, 10) || 0;
    entries.push({ path, changed, binary, renamed: path.includes(' => ') });
  }
  if (!summary && entries.length === 0) {
    return input;
  }
  const binaryCount = entries.filter((entry) => entry.binary).length;
  const renamedCount = entries.filter((entry) => entry.renamed).length;
  const totalFiles = summary?.files ?? entries.length;
  let out = `git diff --stat: ${totalFiles} files +${summary?.added ?? 0} -${summary?.removed ?? 0}`;
  const extras: string[] = [];
  if (binaryCount > 0) {
    extras.push(`binary ${binaryCount}`);
  }
  if (renamedCount > 0) {
    extras.push(`renamed ${renamedCount}`);
  }
  if (modeChanges > 0) {
    extras.push(`mode ${modeChanges}`);
  }
  if (extras.length > 0) {
    out += ` (${extras.join(', ')})`;
  }
  out += '\n';
  for (const entry of entries.slice(0, STAT_FILE_LIMIT)) {
    out += `${truncateLine(entry.path, 160)} | ${entry.binary ? 'Bin' : entry.changed}\n`;
  }
  if (entries.length > STAT_FILE_LIMIT) {
    out += `[…${entries.length - STAT_FILE_LIMIT} files elided…]\n`;
  }
  return out;
}

/**
 * 压缩统一 diff 补丁；无有效文件或无数值信号时原样返回。
 * @param input 原始文本
 * @returns 压缩文本
 */
export function condenseGitDiff(input: string): string {
  const files = parseFiles(input);
  if (files.length === 0) {
    return input;
  }
  const totalAdded = files.reduce((sum, file) => sum + file.added, 0);
  const totalRemoved = files.reduce((sum, file) => sum + file.removed, 0);
  const binaryCount = files.filter((file) => file.binary).length;
  const renamedCount = files.filter((file) => file.renamedFrom !== undefined).length;
  const modeCount = files.filter((file) => file.oldMode !== undefined || file.newMode !== undefined).length;
  if (totalAdded === 0 && totalRemoved === 0 && binaryCount === 0 && renamedCount === 0 && modeCount === 0) {
    return input;
  }
  let out = '';
  for (const file of files.slice(0, STAT_FILE_LIMIT)) {
    const renamed =
      file.renamedFrom !== undefined && file.renamedTo !== undefined
        ? `${file.renamedFrom} → ${file.renamedTo}`
        : file.path;
    out += `${truncateLine(renamed, 160)} | ${file.binary ? 'Bin' : file.added + file.removed}`;
    if (!file.binary) {
      const bar = diffBar(file.added, file.removed);
      if (bar !== '') {
        out += ` ${bar}`;
      }
    }
    if (file.renamedFrom !== undefined) {
      out += ' [renamed]';
    }
    if (file.oldMode !== undefined || file.newMode !== undefined) {
      out += ` [mode ${file.oldMode ?? '?'} → ${file.newMode ?? '?'}]`;
    }
    out += '\n';
  }
  if (files.length > STAT_FILE_LIMIT) {
    out += `[…${files.length - STAT_FILE_LIMIT} files elided…]\n`;
  }
  out += `${files.length} files changed, ${totalAdded} insertions(+), ${totalRemoved} deletions(-)`;
  const extras: string[] = [];
  if (binaryCount > 0) {
    extras.push(`binary ${binaryCount}`);
  }
  if (renamedCount > 0) {
    extras.push(`renamed ${renamedCount}`);
  }
  if (modeCount > 0) {
    extras.push(`mode ${modeCount}`);
  }
  if (extras.length > 0) {
    out += `; ${extras.join(', ')}`;
  }
  out += '\n\n--- Changes ---\n';
  for (const file of files.slice(0, HUNK_FILE_LIMIT)) {
    out += `\nFile: ${truncateLine(file.path, 160)}\n`;
    if (file.binary) {
      out += '  Binary files differ\n';
      continue;
    }
    for (const hunk of file.hunks.slice(0, HUNK_LIMIT)) {
      out += `  ${hunk.header}\n`;
      for (const line of hunk.lines) {
        out += `  ${line}\n`;
      }
    }
    if (file.hunks.length > HUNK_LIMIT) {
      out += `  […${file.hunks.length - HUNK_LIMIT} hunks elided…]\n`;
    }
  }
  if (files.length > HUNK_FILE_LIMIT) {
    out += `\n[…${files.length - HUNK_FILE_LIMIT} files from changes elided…]\n`;
  }
  return out;
}
