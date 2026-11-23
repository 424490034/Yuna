/**
 * gitStatusZCore — `git status -z -uall` 输出解析纯函数（无 IO 依赖，便于单测）。
 *
 * -z 为 porcelain v1 短格式 + NUL 分隔：
 * - 每条记录 `XY <path>`：索引 0/1 为 XY 状态，索引 2 为空格，路径从索引 3 起
 * - 重命名/复制占两段且新路径在前：`R  <new>\0<old>\0`，两段合并为一条
 * - 目录结尾带 `/` 的记录为嵌套仓库（submodule），剥离结尾 `/` 后作为条目保留
 *
 * 产出分区：staged（index 相对 HEAD）/ unstaged（工作区相对 index）/
 * conflict / untracked（-uall 保证未跟踪文件逐条枚举，不再折叠为目录条目）。
 */

import { repoRelToWsRel, statusLabelFromXy } from './gitCore';

/** 冲突 XY 集合（v1 语义；仅入 conflictRels，不参与 staged/unstaged） */
const CONFLICT_XY = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

/** 单条变更条目（工作区相对路径视角） */
export interface GitStatusZEntry {
  /** 工作区相对路径（重命名条目为新路径） */
  rel: string;
  /** XY 两字母状态（v1 短格式；无变更位为空格） */
  xy: string;
  /** 徽标字母（复用 v1 statusLabelFromXy 语义） */
  label: string;
  /** 是否位于暂存区（X 位非空格） */
  staged: boolean;
  /** 是否位于工作区（Y 位非空格或 untracked） */
  unstaged: boolean;
  /** 是否 untracked（xy === '??'） */
  untracked: boolean;
  /** 重命名原路径（仅重命名条目携带） */
  renamedFrom?: string;
  /** 是否为嵌套仓库/子模块记录（原始路径以 `/` 结尾） */
  isSubmodule?: boolean;
}

/** status 查询选项（与渲染层设置项一致；缺省保持既有行为） */
export interface GitStatusQueryOptions {
  /** 未跟踪文件展示方式：隐藏传 -uno，mixed/separate 传 -uall */
  untrackedChanges?: 'mixed' | 'separate' | 'hidden';
  /** 是否忽略子模块变更 */
  ignoreSubmodules?: boolean;
  /** 忽略子模块模式（ignoreSubmodules 为真时生效；缺省 all） */
  ignoreSubmodulesMode?: 'none' | 'untracked' | 'dirty' | 'all';
  /** 条目数量上限（> 0 时生效，超出截断） */
  statusLimit?: number;
  /** 重命名相似度阈值（> 0 时传 --find-renames） */
  similarityThreshold?: number;
  /** 是否启用重命名检测（false 时传 --no-renames） */
  renamed?: boolean;
}

/** 截断结果：保留条目与丢弃数量 */
export interface GitStatusLimitResult {
  /** 截断后的解析结果 */
  result: GitStatusZResult;
  /** 是否发生截断 */
  truncated: boolean;
  /** 被丢弃的条目数量 */
  truncatedCount: number;
}

/** 解析结果：分区列表 + 平面映射（renderer 消费 stagedRels/unstagedRels/conflictRels/changedPaths/pathStatus/lines） */
export interface GitStatusZResult {
  entries: GitStatusZEntry[];
  /** 暂存区变更（工作区相对路径） */
  stagedRels: string[];
  /** 工作区变更（不含 untracked；工作区相对路径） */
  unstagedRels: string[];
  /** 未跟踪文件（xy === '??'；工作区相对路径） */
  untrackedRels: string[];
  /** 冲突文件（工作区相对路径） */
  conflictRels: string[];
  /** 全部变更路径（conflict ∪ untracked ∪ staged ∪ unstaged，首次出现顺序） */
  changedPaths: string[];
  /** 路径 → { xy, label }（与 v1 消费契约一致） */
  pathStatus: Record<string, { xy: string; label: string }>;
  /** 渲染层遗留 lines 形状（`XY rel`） */
  lines: string[];
}

/** 首次出现的路径登记 changedPaths/pathStatus/lines（后续重复仅推进分区数组） */
function pushFirstSeen(
  result: GitStatusZResult,
  seen: Set<string>,
  rel: string,
  xy: string,
  label: string,
): void {
  if (seen.has(rel)) {
    return;
  }
  seen.add(rel);
  result.changedPaths.push(rel);
  result.pathStatus[rel] = { xy, label };
  result.lines.push(`${xy} ${rel}`);
}

/** 将未知值收窄为合法未跟踪展示方式 */
function asUntrackedChanges(
  value: unknown,
): GitStatusQueryOptions['untrackedChanges'] {
  return value === 'mixed' || value === 'separate' || value === 'hidden' ? value : undefined;
}

/** 将未知值收窄为合法子模块忽略模式 */
function asIgnoreSubmodulesMode(
  value: unknown,
): GitStatusQueryOptions['ignoreSubmodulesMode'] {
  return value === 'none' || value === 'untracked' || value === 'dirty' || value === 'all'
    ? value
    : undefined;
}

/** 将未知值收窄为正整数（非法或非正返回 undefined） */
function asPositiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return undefined;
  }
  const n = Math.floor(value);
  return n > 0 ? n : undefined;
}

/** 规范化 status 查询选项：非对象回退空选项，非法字段逐项丢弃 */
export function normalizeGitStatusOptions(value: unknown): GitStatusQueryOptions {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const raw = value as Record<string, unknown>;
  const options: GitStatusQueryOptions = {};
  const untrackedChanges = asUntrackedChanges(raw.untrackedChanges);
  if (untrackedChanges) {
    options.untrackedChanges = untrackedChanges;
  }
  if (raw.ignoreSubmodules === true) {
    options.ignoreSubmodules = true;
  }
  const ignoreSubmodulesMode = asIgnoreSubmodulesMode(raw.ignoreSubmodulesMode);
  if (ignoreSubmodulesMode) {
    options.ignoreSubmodulesMode = ignoreSubmodulesMode;
  }
  const statusLimit = asPositiveInt(raw.statusLimit);
  if (statusLimit !== undefined) {
    options.statusLimit = statusLimit;
  }
  const similarityThreshold = asPositiveInt(raw.similarityThreshold);
  if (similarityThreshold !== undefined) {
    options.similarityThreshold = similarityThreshold;
  }
  if (typeof raw.renamed === 'boolean') {
    options.renamed = raw.renamed;
  }
  return options;
}

/** 分支摘要：取自 `status --branch` 头部，等价于独立 rev-parse/rev-list 组合 */
export interface GitStatusBranchInfo {
  /** 当前分支名（detached 为 HEAD，未提交仓库为分支名） */
  branch: string;
  /** 是否已配置上游 */
  hasUpstream: boolean;
  /** 本地领先上游的提交数（outgoing） */
  ahead: number;
  /** 本地落后上游的提交数（incoming） */
  behind: number;
}

/** 空分支摘要（无头部或非法输入时回退） */
const EMPTY_BRANCH_INFO: GitStatusBranchInfo = {
  branch: '',
  hasUpstream: false,
  ahead: 0,
  behind: 0,
};

/**
 * 解析 `status --branch -z` 的分支头（`## ...`）。
 * 兼容：`## main...origin/main [ahead 1, behind 2]` / `## main`（无上游）/
 * `## HEAD (no branch)`（detached）/ `## No commits yet on main` / `[gone]`。
 */
export function parseGitStatusBranchHeader(line: string): GitStatusBranchInfo {
  const raw = (line ?? '').trim();
  if (!raw.startsWith('## ')) {
    return { ...EMPTY_BRANCH_INFO };
  }
  let body = raw.slice(3).trim();
  // info 未提交仓库：`No commits yet on <branch>`
  const noCommits = /^No commits yet on (.+)$/i.exec(body);
  if (noCommits) {
    return { branch: (noCommits[1] ?? '').trim(), hasUpstream: false, ahead: 0, behind: 0 };
  }
  // info detached HEAD：`HEAD (no branch)`
  const detached = /^(.+?)\s+\(no branch\)$/i.exec(body);
  if (detached) {
    return { branch: (detached[1] ?? '').trim(), hasUpstream: false, ahead: 0, behind: 0 };
  }
  // info 剥离尾部领先/落后计数（`[ahead N, behind M]` 或 `[gone]`）
  let ahead = 0;
  let behind = 0;
  const bracket = /\[([^\]]*)\]\s*$/.exec(body);
  if (bracket) {
    const inner = bracket[1] ?? '';
    const aheadMatch = /ahead\s+(\d+)/i.exec(inner);
    if (aheadMatch) {
      ahead = Number(aheadMatch[1]) || 0;
    }
    const behindMatch = /behind\s+(\d+)/i.exec(inner);
    if (behindMatch) {
      behind = Number(behindMatch[1]) || 0;
    }
    body = body.slice(0, bracket.index).trim();
  }
  // info 上游分隔符 `...`（分支名规范禁止 `..`，可安全切分）
  const sep = body.indexOf('...');
  if (sep < 0) {
    return { branch: body, hasUpstream: false, ahead: 0, behind: 0 };
  }
  const branch = body.slice(0, sep).trim();
  const upstream = body.slice(sep + 3).trim();
  return { branch, hasUpstream: upstream.length > 0, ahead, behind };
}

/**
 * 组装聚合查询参数：在 `status -z ...` 中插入 `--branch`，
 * 使分支/上游/领先落后与变更条目在同一次 git 调用内返回。
 */
export function buildGitStatusAggregateArgs(options: GitStatusQueryOptions = {}): string[] {
  const args = buildGitStatusArgs(options);
  args.splice(1, 0, '--branch');
  return args;
}

/** 聚合解析结果：分支摘要 + 变更解析 */
export type GitStatusAggregateResult = GitStatusBranchInfo & GitStatusZResult;

/**
 * 解析 `status --branch -z` 输出：首段为分支头则剥离并解析，其余按 v1 记录解析。
 * 无分支头时等价 parseGitStatusZ（保持旧调用零影响）。
 */
export function parseGitStatusAggregateZ(
  stdout: string,
  root: string,
  topLevel: string,
): GitStatusAggregateResult {
  const segments = stdout.split('\0');
  let info: GitStatusBranchInfo = { ...EMPTY_BRANCH_INFO };
  let body = stdout;
  if (segments.length > 0 && (segments[0] ?? '').startsWith('## ')) {
    info = parseGitStatusBranchHeader(segments[0] ?? '');
    body = segments.slice(1).join('\0');
  }
  return { ...parseGitStatusZ(body, root, topLevel), ...info };
}

/**
 * 组装 `git status` 参数：缺省保持 `status -z -uall`。
 * hidden → -uno；mixed/separate → -uall；忽略子模块与重命名按选项追加。
 */
export function buildGitStatusArgs(options: GitStatusQueryOptions = {}): string[] {
  const args = ['status', '-z'];
  args.push(options.untrackedChanges === 'hidden' ? '-uno' : '-uall');
  if (options.ignoreSubmodules) {
    args.push(`--ignore-submodules=${options.ignoreSubmodulesMode ?? 'all'}`);
  }
  // info --no-renames 优先于相似度阈值：显式关闭检测时不再追加 --find-renames
  if (options.renamed === false) {
    args.push('--no-renames');
  } else if (options.similarityThreshold !== undefined && options.similarityThreshold > 0) {
    args.push(`--find-renames=${options.similarityThreshold}%`);
  } else if (options.renamed === true) {
    args.push('--find-renames');
  }
  return args;
}

/** 按条目上限截断解析结果：各分区、changedPaths、pathStatus 与 lines 同步收敛 */
export function applyGitStatusLimit(
  result: GitStatusZResult,
  limit: number,
): GitStatusLimitResult {
  const max = asPositiveInt(limit);
  if (max === undefined || result.entries.length <= max) {
    return { result, truncated: false, truncatedCount: 0 };
  }
  const entries = result.entries.slice(0, max);
  const kept = new Set(entries.map((entry) => entry.rel));
  const pathStatus: Record<string, { xy: string; label: string }> = {};
  for (const entry of entries) {
    pathStatus[entry.rel] = { xy: entry.xy, label: entry.label };
  }
  const keptOnly = (rels: string[]): string[] => rels.filter((rel) => kept.has(rel));
  return {
    result: {
      entries,
      stagedRels: keptOnly(result.stagedRels),
      unstagedRels: keptOnly(result.unstagedRels),
      untrackedRels: keptOnly(result.untrackedRels),
      conflictRels: keptOnly(result.conflictRels),
      changedPaths: keptOnly(result.changedPaths),
      pathStatus,
      lines: entries.map((entry) => `${entry.xy} ${entry.rel}`),
    },
    truncated: true,
    truncatedCount: result.entries.length - max,
  };
}

/**
 * 解析 `git status -z -uall` 的 NUL 分隔输出。
 * root/topLevel 用于子目录工作区的路径映射（与 collectGitStatus 同语义）。
 */
export function parseGitStatusZ(
  stdout: string,
  root: string,
  topLevel: string,
): GitStatusZResult {
  const result: GitStatusZResult = {
    entries: [],
    stagedRels: [],
    unstagedRels: [],
    untrackedRels: [],
    conflictRels: [],
    changedPaths: [],
    pathStatus: {},
    lines: [],
  };
  const seen = new Set<string>();
  const segments = stdout.split('\0');
  for (let i = 0; i < segments.length; i++) {
    const record = segments[i];
    // 有效记录至少 `XY ` 四字符（X/Y + 空格）；末尾空段跳过
    if (record.length < 4) {
      continue;
    }
    const xy = record.slice(0, 2);
    const path = record.slice(3);
    // 重命名/复制：-z 下占两段且新路径在前，下一段为原路径，两段合并为一条
    let renamedFrom: string | undefined;
    if (xy[0] === 'R' || xy[1] === 'R' || xy[0] === 'C') {
      const origin = segments[i + 1];
      if (origin !== undefined && origin.length > 0) {
        renamedFrom = origin;
      }
      i += 1;
    }
    // 目录结尾带 / 的记录为嵌套仓库（submodule）：剥离结尾 / 后作为条目保留
    const isSubmodule = path.endsWith('/');
    const cleanPath = isSubmodule ? path.slice(0, -1) : path;
    // 仓库相对路径 → 工作区相对路径（越界跳过）
    const rel = repoRelToWsRel(cleanPath, root, topLevel);
    if (!rel) {
      continue;
    }
    // 子模块条目统一按 XY 进 staged/unstaged，避免目录记录被静默丢弃
    if (isSubmodule) {
      const staged = xy[0] !== ' ';
      const untracked = xy === '??';
      const unstaged = xy[1] !== ' ' || untracked;
      const label = statusLabelFromXy(xy);
      result.entries.push({
        rel,
        xy,
        label,
        staged,
        unstaged,
        untracked,
        ...(renamedFrom ? { renamedFrom } : {}),
        isSubmodule: true,
      });
      if (staged) {
        result.stagedRels.push(rel);
      }
      if (unstaged) {
        result.unstagedRels.push(rel);
      }
      pushFirstSeen(result, seen, rel, xy, label);
      continue;
    }
    // 冲突：仅入 conflictRels，不参与 staged/unstaged
    if (CONFLICT_XY.has(xy)) {
      result.entries.push({
        rel,
        xy,
        label: 'U',
        staged: false,
        unstaged: false,
        untracked: false,
        renamedFrom,
      });
      result.conflictRels.push(rel);
      pushFirstSeen(result, seen, rel, xy, 'U');
      continue;
    }
    // untracked：仅入 untrackedRels
    if (xy === '??') {
      result.entries.push({
        rel,
        xy,
        label: 'U',
        staged: false,
        unstaged: true,
        untracked: true,
      });
      result.untrackedRels.push(rel);
      pushFirstSeen(result, seen, rel, xy, 'U');
      continue;
    }
    // ignored（!!）：本仓库从不传 --ignored，防御性跳过
    if (xy === '!!') {
      continue;
    }
    // 普通条目：X/Y 位非空格分别计入 staged/unstaged
    const staged = xy[0] !== ' ';
    const unstaged = xy[1] !== ' ';
    const label = statusLabelFromXy(xy);
    result.entries.push({
      rel,
      xy,
      label,
      staged,
      unstaged,
      untracked: false,
      renamedFrom,
    });
    if (staged) {
      result.stagedRels.push(rel);
    }
    if (unstaged) {
      result.unstagedRels.push(rel);
    }
    pushFirstSeen(result, seen, rel, xy, label);
  }
  return result;
}
