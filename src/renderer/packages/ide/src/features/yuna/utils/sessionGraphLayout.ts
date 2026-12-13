/**
 * sessionGraphLayout — 会话分支树布局纯函数。
 *
 * 语义：
 * - 分叉点的支线先以更深一级缩进展开，主线在支线闭合后按原深度继续；
 * - 行输出 guides（各层竖线是否延续）与连接符（├─ / └─），供渲染层画 lane 图；
 * - 分支计数取节点子树末端数；活动路径与当前 leaf 单独标注。
 */

import type {
  SessionGraphNode,
  SessionGraphPayload,
} from '../types/sessionGraphTypes';

/** 布局行（渲染与命中测试的唯一数据源） */
export interface SessionGraphRow {
  /** 条目 id */
  id: string;
  /** 图节点 */
  node: SessionGraphNode;
  /** 缩进层级（lane 列） */
  depth: number;
  /** 父条目 id */
  parentId: string | null;
  /** 同级分支数（>1 表示本行是分叉支线） */
  siblings: number;
  /** 是否同级最后一个分支（画 └─） */
  lastSibling: boolean;
  /** 每一层的竖线是否延续 */
  guides: readonly boolean[];
  /** 分支连接符 */
  connector: 'none' | 'tee' | 'corner';
  /** 是否分叉点 */
  isFork: boolean;
  /** 是否分支末端 */
  isLeaf: boolean;
  /** 是否可回退（消息类条目） */
  rewindable: boolean;
  /** 是否在当前活动分支上 */
  active: boolean;
  /** 是否当前 leaf */
  isCurrentLeaf: boolean;
  /** 子树末端数（分支计数） */
  branchCount: number;
  /** 在当前展示消息中的下标（非当前分支条目为 null） */
  messageIndex: number | null;
}

/** 布局结果 */
export interface SessionGraphLayout {
  /** 逐行数据 */
  rows: SessionGraphRow[];
  /** lane 列数（最大深度 + 1） */
  laneCount: number;
  /** 当前活动 leaf */
  currentLeafId: string | null;
}

/** 单行待展开节点 */
interface PendingRow {
  /** 条目 id */
  id: string;
  /** 缩进层级 */
  depth: number;
  /** 父条目 id */
  parentId: string | null;
  /** 层级竖线 */
  guides: readonly boolean[];
  /** 同级分支数 */
  siblings: number;
  /** 是否同级最后一个 */
  lastSibling: boolean;
}

/** 复制 guides 并覆盖指定列 */
function withGuide(guides: readonly boolean[], index: number, value: boolean): readonly boolean[] {
  if (index < 0 || index >= guides.length) {
    return guides;
  }
  const next = [...guides];
  next[index] = value;
  return next;
}

/** 分支优先级：活动路径优先，其次末端数多的分支，最后按原顺序靠后的分支 */
function orderSiblings(
  ids: readonly string[],
  byId: ReadonlyMap<string, SessionGraphNode>,
  activePath: ReadonlySet<string>,
): string[] {
  if (ids.length < 2) {
    return [...ids];
  }
  const indexed = ids.map((id, index) => ({ id, index, node: byId.get(id) }));
  indexed.sort((a, b) => {
    const aActive = activePath.has(a.id) ? 1 : 0;
    const bActive = activePath.has(b.id) ? 1 : 0;
    if (aActive !== bActive) {
      return bActive - aActive;
    }
    const aCount = a.node?.branchCount ?? 0;
    const bCount = b.node?.branchCount ?? 0;
    if (aCount !== bCount) {
      return bCount - aCount;
    }
    return b.index - a.index;
  });
  return indexed.map((item) => item.id);
}

/**
 * 计算分支树布局。
 * @param payload 主进程分支图投影
 * @param messageIndexById 当前展示消息 id → 下标映射
 * @returns 逐行布局数据
 */
export function layoutSessionGraph(
  payload: SessionGraphPayload,
  messageIndexById: ReadonlyMap<string, number> = new Map(),
): SessionGraphLayout {
  const byId = new Map<string, SessionGraphNode>();
  const children = new Map<string, string[]>();
  for (const node of payload.nodes) {
    byId.set(node.id, node);
  }
  const roots: string[] = [];
  for (const node of payload.nodes) {
    if (node.parentId && byId.has(node.parentId)) {
      const bucket = children.get(node.parentId);
      if (bucket) {
        bucket.push(node.id);
      } else {
        children.set(node.parentId, [node.id]);
      }
    } else {
      roots.push(node.id);
    }
  }
  // info 活动路径：当前 leaf 回溯到根
  const activePath = new Set<string>();
  let cursor = payload.currentLeafId;
  const guard = new Set<string>();
  while (cursor && byId.has(cursor) && !guard.has(cursor)) {
    guard.add(cursor);
    activePath.add(cursor);
    cursor = byId.get(cursor)?.parentId ?? null;
  }
  const rows: SessionGraphRow[] = [];
  const pending: PendingRow[] = [];
  const pushSiblings = (
    ids: readonly string[],
    depth: number,
    parentId: string | null | undefined,
    guides: readonly boolean[],
    siblings = ids.length,
  ): void => {
    for (let index = ids.length - 1; index >= 0; index -= 1) {
      pending.push({
        id: ids[index]!,
        depth,
        parentId: parentId ?? null,
        guides,
        siblings,
        lastSibling: index === ids.length - 1,
      });
    }
  };
  const orderedRoots = orderSiblings(roots, byId, activePath);
  pushSiblings(orderedRoots, 0, null, []);
  while (pending.length > 0) {
    const item = pending.pop()!;
    const node = byId.get(item.id);
    if (!node) {
      continue;
    }
    const childIds = orderSiblings(children.get(node.id) ?? [], byId, activePath);
    const connector: SessionGraphRow['connector'] =
      item.parentId && item.siblings > 1 && item.depth > 0
        ? item.lastSibling
          ? 'corner'
          : 'tee'
        : 'none';
    rows.push({
      id: node.id,
      node,
      depth: item.depth,
      parentId: item.parentId,
      siblings: item.siblings,
      lastSibling: item.lastSibling,
      guides: item.guides,
      connector,
      isFork: childIds.length > 1,
      isLeaf: childIds.length === 0,
      rewindable: node.kind === 'message' || node.kind === 'custom_message',
      active: activePath.has(node.id),
      isCurrentLeaf: node.id === payload.currentLeafId,
      branchCount: node.branchCount,
      messageIndex: messageIndexById.get(node.id) ?? null,
    });
    const below =
      item.siblings > 1 && item.depth > 0
        ? withGuide(item.guides, item.depth - 1, !item.lastSibling)
        : item.guides;
    // info 多根会话：每个根的子节点都从更深一级开始，避免根之间误连
    if (orderedRoots.length > 1 && item.parentId === null) {
      pushSiblings(childIds, item.depth + 1, node.id, [...below, false]);
      continue;
    }
    if (childIds[0]) {
      pending.push({
        id: childIds[0],
        depth: item.depth,
        parentId: node.id,
        guides: below,
        siblings: 1,
        lastSibling: true,
      });
    }
    if (childIds.length > 1) {
      pushSiblings(childIds.slice(1), item.depth + 1, node.id, [...below, false], childIds.length);
    }
  }
  const laneCount = rows.reduce((max, row) => Math.max(max, row.depth + 1), 0);
  return { rows, laneCount, currentLeafId: payload.currentLeafId };
}
