/**
 * gitStatusZCore — `git status -z -uall` 输出解析纯函数（无 IO 依赖，便于单测）。
 *
 * -z 为 porcelain v1 短格式 + NUL 分隔：
 * - 每条记录 `XY <path>`：索引 0/1 为 XY 状态，索引 2 为空格，路径从索引 3 起
 * - 重命名/复制占两段且新路径在前：`R  <new>\0<old>\0`，两段合并为一条
 * - 目录结尾带 `/` 的记录为嵌套仓库（submodule），不作为文件条目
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
    // 目录结尾带 / 的记录为嵌套仓库（submodule），不作为文件条目
    if (path.endsWith('/')) {
      continue;
    }
    // 仓库相对路径 → 工作区相对路径（越界跳过）
    const rel = repoRelToWsRel(path, root, topLevel);
    if (!rel) {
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
