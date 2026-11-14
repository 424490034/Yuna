/**
 * minimizerGitStatus — git status 输出压缩
 *
 * 汇总短/长格式状态后输出分支、分叉、stash、进行中操作、计数与路径锚点；
 * 路径超过上限时给出显式省略计数。
 */

import { collectStatus, type StatusSummary } from './gitStatusParse';

/** 路径锚点保留上限 */
const STATUS_PATH_LIMIT = 40;

/**
 * 格式化汇总，路径超过上限时追加省略计数。
 * @param summary 汇总
 * @returns 压缩文本
 */
function formatStatus(summary: StatusSummary): string {
  let out = '';
  if (summary.state !== undefined) {
    out += `state: ${summary.state}\n`;
  }
  if (summary.branch !== undefined) {
    out += `branch ${summary.branch}\n`;
  }
  if (summary.divergence !== undefined) {
    out += `${summary.divergence}\n`;
  }
  if (summary.stash !== undefined) {
    out += `${summary.stash}\n`;
  }
  if (summary.clean && summary.paths.length === 0) {
    return `${out}clean\n`;
  }
  out += `staged ${summary.staged}, unstaged ${summary.unstaged}, untracked ${summary.untracked}`;
  if (summary.conflicts > 0) {
    out += `, conflicts ${summary.conflicts}`;
  }
  out += '\n';
  for (const path of summary.paths.slice(0, STATUS_PATH_LIMIT)) {
    out += `${path}\n`;
  }
  if (summary.paths.length > STATUS_PATH_LIMIT) {
    out += `[…${summary.paths.length - STATUS_PATH_LIMIT} paths elided…]\n`;
  }
  return out;
}

/**
 * 压缩 git status 输出；无有效信号时原样返回。
 * @param input 原始输出
 * @returns 压缩文本
 */
export function condenseGitStatus(input: string): string {
  const summary = collectStatus(input);
  return summary.recognized ? formatStatus(summary) : input;
}
