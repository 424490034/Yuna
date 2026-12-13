/**
 * sessionGraphCompare — 两条分支并排比较（定位分叉点并输出各侧尾部）。
 */

import type { SessionGraphRow } from './sessionGraphLayout';

/** 比较链条目 */
export interface SessionGraphCompareEntry {
  /** 行 id */
  id: string;
  /** 条目种类 */
  kind: string;
  /** 消息角色 */
  role?: string;
  /** 预览正文 */
  text: string;
  /** 是否在当前活动分支上 */
  active: boolean;
}

/** 并排比较结果 */
export interface SessionGraphComparison {
  /** 共同祖先条目（无则 null） */
  common: SessionGraphCompareEntry | null;
  /** 左侧分支分叉后的条目（根到选中方向） */
  left: SessionGraphCompareEntry[];
  /** 右侧分支分叉后的条目 */
  right: SessionGraphCompareEntry[];
}

/** 行 → 比较条目 */
function toEntry(row: SessionGraphRow): SessionGraphCompareEntry {
  return {
    id: row.id,
    kind: row.node.kind,
    ...(row.node.role ? { role: row.node.role } : {}),
    text: row.node.text,
    active: row.active,
  };
}

/**
 * 沿 parentId 回溯出根到该行的 id 链。
 * @param byId 行索引
 * @param id 目标行 id
 * @returns 根在前的 id 链（防环）
 */
function ancestorIds(byId: ReadonlyMap<string, SessionGraphRow>, id: string): string[] {
  const chain: string[] = [];
  const seen = new Set<string>();
  let cursor: string | null = id;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    chain.push(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  return chain.reverse();
}

/**
 * 构建两条分支的并排比较。
 * @param rows 布局行
 * @param leftId 左侧行 id
 * @param rightId 右侧行 id
 * @returns 比较结果；任一行不存在返回 null
 */
export function buildBranchComparison(
  rows: readonly SessionGraphRow[],
  leftId: string,
  rightId: string,
): SessionGraphComparison | null {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const leftRow = byId.get(leftId);
  const rightRow = byId.get(rightId);
  if (!leftRow || !rightRow) {
    return null;
  }
  const leftChain = ancestorIds(byId, leftId);
  const rightChain = ancestorIds(byId, rightId);
  // info 找到两条链的公共前缀长度
  let common = 0;
  while (
    common < leftChain.length &&
    common < rightChain.length &&
    leftChain[common] === rightChain[common]
  ) {
    common += 1;
  }
  const commonId = common > 0 ? leftChain[common - 1]! : null;
  const commonRow = commonId ? byId.get(commonId) : undefined;
  const tail = (chain: readonly string[]): SessionGraphCompareEntry[] =>
    chain.slice(common).map((id) => toEntry(byId.get(id)!));
  return {
    common: commonRow ? toEntry(commonRow) : null,
    left: tail(leftChain),
    right: tail(rightChain),
  };
}
