/**
 * gitStatusView — 由瘦身 status 条目派生渲染层视图（pathStatus / lines / changedPaths）。
 *
 * 服务端聚合响应只回 entries + 分区，重复的 pathStatus/lines/changedPaths 由这里在渲染层还原，
 * 既保证既有消费契约不变，又减少大仓库 status 传输体积。
 */

import type { GitPathStatusMap } from '../explorer/types';

/** 派生所需的轻量条目（与服务端 GitStatusZEntry 字段一致） */
export interface GitStatusEntryLike {
  /** 工作区相对路径（重命名条目为新路径） */
  rel: string;
  /** XY 两字母状态 */
  xy: string;
  /** 徽标字母 */
  label: string;
}

/** 派生视图（与旧 status 响应字段同名同形状） */
export interface GitStatusDerivedView {
  /** 路径 → { xy, label } 映射 */
  pathStatus: GitPathStatusMap;
  /** 渲染层遗留 lines 形状（`XY rel`） */
  lines: string[];
  /** 全部变更路径（保持条目顺序） */
  changedPaths: string[];
}

/**
 * 由条目派生 pathStatus/lines/changedPaths。
 * @param entries 服务端聚合返回的条目（可为空）
 * @returns 派生视图
 */
export function deriveGitStatusView(
  entries: readonly GitStatusEntryLike[] | undefined,
): GitStatusDerivedView {
  const pathStatus: GitPathStatusMap = {};
  const lines: string[] = [];
  const changedPaths: string[] = [];
  for (const entry of entries ?? []) {
    pathStatus[entry.rel] = { xy: entry.xy, label: entry.label };
    lines.push(`${entry.xy} ${entry.rel}`);
    changedPaths.push(entry.rel);
  }
  return { pathStatus, lines, changedPaths };
}
