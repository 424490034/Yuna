/**
 * minimizerGitStatusParse — git status 输出解析
 *
 * 同时识别短格式（`M  path` / `?? path`）与长格式（分节标题 + `modified:` 等）；
 * untracked 只按缩进判定，避免把 git 的提示语误计为文件。
 */

import { splitLines, truncateLine } from './primitives';

/** 状态汇总 */
export interface StatusSummary {
  /** 分支名 */
  branch?: string;
  /** 与上游分叉说明 */
  divergence?: string;
  /** stash 说明 */
  stash?: string;
  /** 工作区是否干净 */
  clean: boolean;
  /** 已暂存条目数 */
  staged: number;
  /** 未暂存条目数 */
  unstaged: number;
  /** 未跟踪条目数 */
  untracked: number;
  /** 冲突条目数 */
  conflicts: number;
  /** 保留的路径锚点 */
  paths: string[];
  /** 进行中的 git 操作 */
  state?: string;
  /** 是否识别到任何有效信号 */
  recognized: boolean;
}

/** 短状态前两位允许的字符 */
const SHORT_STATUS_RE = /^[ MADRCU?!]{2}\s/;

/** 解析短格式状态行（已消费返回 true） */
function parseShortStatus(line: string, summary: StatusSummary): boolean {
  if (!SHORT_STATUS_RE.test(line)) {
    return false;
  }
  const status = line.slice(0, 2);
  const path = line.slice(3).trim();
  if (status === '  ' || status === '!!') {
    return true;
  }
  if (status === '??') {
    summary.untracked += 1;
  } else if (status.includes('U')) {
    summary.conflicts += 1;
  } else {
    if (status[0] !== ' ') {
      summary.staged += 1;
    }
    if (status[1] !== ' ') {
      summary.unstaged += 1;
    }
  }
  if (path !== '') {
    summary.paths.push(`${status.trim()} ${truncateLine(path, 160)}`);
  }
  summary.recognized = true;
  return true;
}

/** 识别进行中的 git 操作（无则 undefined） */
function detectState(line: string): string | undefined {
  if (
    line.startsWith('You are currently rebasing') ||
    line.startsWith('You are currently editing') ||
    line.startsWith('You are currently splitting') ||
    line.startsWith('Last command done') ||
    line.startsWith('Next command to do') ||
    line.startsWith('No commands remaining')
  ) {
    return 'rebasing';
  }
  if (line.startsWith('You are currently cherry-picking')) {
    return 'cherry-pick';
  }
  if (line.startsWith('You are currently reverting')) {
    return 'revert';
  }
  if (line.startsWith('You are currently bisecting')) {
    return 'bisect';
  }
  if (line.startsWith('You are in the middle of an am session')) {
    return 'am';
  }
  if (line.startsWith('You are in a sparse checkout')) {
    return 'sparse-checkout';
  }
  if (line === 'You have unmerged paths.') {
    return 'merge-conflict';
  }
  return undefined;
}

/** 解析长格式条目行（已消费返回 true） */
function parseLongEntry(params: {
  line: string;
  raw: string;
  inStaged: boolean;
  inUntracked: boolean;
  summary: StatusSummary;
}): boolean {
  const { line, raw, inStaged, inUntracked, summary } = params;
  // info 未跟踪分节只认缩进行；分节内的 git 提示语以括号开头，不计为文件
  if (inUntracked) {
    if (/^[ \t]/.test(raw) && !line.startsWith('(')) {
      summary.untracked += 1;
      summary.paths.push(`?? ${truncateLine(line, 160)}`);
      summary.recognized = true;
    }
    return true;
  }
  const entries: Array<{ prefix: string; label: string; staged: boolean; conflict?: boolean }> = [
    { prefix: 'modified:', label: 'M', staged: inStaged },
    { prefix: 'deleted:', label: 'D', staged: inStaged },
    { prefix: 'new file:', label: 'A', staged: true },
    { prefix: 'renamed:', label: 'R', staged: true },
    { prefix: 'both modified:', label: 'UU', staged: false, conflict: true },
    { prefix: 'both added:', label: 'AA', staged: false, conflict: true },
    { prefix: 'both deleted:', label: 'DD', staged: false, conflict: true },
    { prefix: 'added by us:', label: 'AU', staged: false, conflict: true },
    { prefix: 'added by them:', label: 'UA', staged: false, conflict: true },
    { prefix: 'deleted by us:', label: 'DU', staged: false, conflict: true },
    { prefix: 'deleted by them:', label: 'UD', staged: false, conflict: true },
  ];
  for (const entry of entries) {
    if (!line.startsWith(entry.prefix)) {
      continue;
    }
    if (entry.conflict) {
      summary.conflicts += 1;
    } else if (entry.staged) {
      summary.staged += 1;
    } else {
      summary.unstaged += 1;
    }
    summary.paths.push(
      `${entry.label} ${truncateLine(line.slice(entry.prefix.length).trim(), 160)}`,
    );
    summary.recognized = true;
    return true;
  }
  return false;
}

/**
 * 汇总 status 输出。
 * @param input 原始输出
 * @returns 汇总
 */
export function collectStatus(input: string): StatusSummary {
  const summary: StatusSummary = {
    clean: false,
    staged: 0,
    unstaged: 0,
    untracked: 0,
    conflicts: 0,
    paths: [],
    recognized: false,
  };
  let inStaged = false;
  let inUntracked = false;
  for (const raw of splitLines(input)) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    if (line.startsWith('## ')) {
      summary.branch = line.slice(3);
      summary.recognized = true;
      continue;
    }
    if (parseShortStatus(line, summary)) {
      continue;
    }
    if (trimmed.startsWith('On branch ')) {
      summary.branch = trimmed.slice('On branch '.length);
      summary.recognized = true;
      continue;
    }
    if (
      trimmed.startsWith('Your branch is ahead') ||
      trimmed.startsWith('Your branch is behind') ||
      trimmed.startsWith('Your branch and') ||
      trimmed.startsWith('HEAD detached')
    ) {
      summary.divergence = trimmed;
      summary.recognized = true;
      continue;
    }
    if (trimmed.startsWith('Your stash currently has ')) {
      summary.stash = trimmed;
      summary.recognized = true;
      continue;
    }
    if (trimmed.startsWith('nothing to commit') || trimmed === 'working tree clean') {
      summary.clean = true;
      summary.recognized = true;
      continue;
    }
    if (!inUntracked) {
      const state = detectState(trimmed);
      if (state !== undefined) {
        summary.state = state;
        summary.recognized = true;
        continue;
      }
    }
    if (trimmed.startsWith('Changes to be committed:')) {
      inStaged = true;
      inUntracked = false;
      continue;
    }
    if (
      trimmed.startsWith('Changes not staged for commit:') ||
      trimmed.startsWith('Unmerged paths:')
    ) {
      inStaged = false;
      inUntracked = false;
      continue;
    }
    if (trimmed.startsWith('Untracked files:')) {
      inUntracked = true;
      inStaged = false;
      continue;
    }
    parseLongEntry({ line: trimmed, raw: line, inStaged, inUntracked, summary });
  }
  return summary;
}
