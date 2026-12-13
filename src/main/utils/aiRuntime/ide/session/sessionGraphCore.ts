/**
 * sessionGraphCore — 会话分支图投影核心。
 *
 * 职责：把会话 JSONL 条目树投影为渲染层可直接布局的最小图数据：
 * - 仅保留对话条目（消息 / 自定义消息 / 分叉摘要 / 压缩摘要）；
 * - 被跳过的簿记条目按最近保留祖先重挂，保证分支结构不因过滤断裂；
 * - 计算每个节点的子树末端数（分支计数）与当前活动 leaf。
 */

import { inferLeaf, type SessionEntry } from './sessionEntriesCore';

/** 单条预览正文最大字符数（分支树只用于辨识相邻分支） */
export const SESSION_GRAPH_PREVIEW_CHARS = 240;

/** 图节点（渲染层布局数据源） */
export interface SessionGraphNode {
  /** 条目 id（与当前消息 id 同一来源） */
  id: string;
  /** 重挂后的父条目 id（根为 null） */
  parentId: string | null;
  /** 条目种类 */
  kind: string;
  /** 消息角色（非消息条目缺省） */
  role?: string;
  /** 单行预览正文 */
  text: string;
  /** 消息终态标注（失败 / 中止） */
  status?: string;
  /** 子树末端数（分支计数；叶节点为 1） */
  branchCount: number;
  /** 条目时间戳（排序兜底） */
  timestamp: number;
}

/** 图投影结果 */
export interface SessionGraphPayload {
  /** 全部保留节点（JSONL 追加顺序） */
  nodes: SessionGraphNode[];
  /** 当前活动 leaf（被跳过条目已重挂） */
  currentLeafId: string | null;
}

/** 参与分支图的条目种类 */
const GRAPH_ENTRY_KINDS: ReadonlySet<string> = new Set([
  'message',
  'custom_message',
  'branch_summary',
  'compaction',
]);

/** 折叠空白并截断为单行预览 */
function toPreviewText(content: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (normalized.length <= SESSION_GRAPH_PREVIEW_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, SESSION_GRAPH_PREVIEW_CHARS)}…`;
}

/** 读取条目正文预览（非对话条目返回空串） */
function previewOf(entry: SessionEntry): string {
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    return toPreviewText(entry.content);
  }
  if (entry.kind === 'branch_summary' || entry.kind === 'compaction') {
    return toPreviewText(entry.summary);
  }
  return '';
}

/** 条目是否进入分支图 */
function isGraphEntry(entry: SessionEntry): boolean {
  return GRAPH_ENTRY_KINDS.has(entry.kind);
}

/** 条目携带的消息角色（非消息条目缺省） */
function roleOf(entry: SessionEntry): string | undefined {
  return entry.kind === 'message' || entry.kind === 'custom_message' ? entry.role : undefined;
}

/** 条目携带的消息终态（仅消息条目） */
function statusOf(entry: SessionEntry): string | undefined {
  return entry.kind === 'message' && typeof entry.status === 'string' ? entry.status : undefined;
}

/**
 * 沿父链寻找最近的保留祖先。
 * @param startId 起始父 id
 * @param byId 全量条目索引
 * @param keptIds 保留条目 id 集合
 * @returns 最近保留祖先 id；不存在返回 null
 */
function nearestKeptAncestor(
  startId: string | null | undefined,
  byId: ReadonlyMap<string, SessionEntry>,
  keptIds: ReadonlySet<string>,
): string | null {
  let cursor = startId ?? null;
  const seen = new Set<string>();
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    if (keptIds.has(cursor)) {
      return cursor;
    }
    const entry = byId.get(cursor);
    if (!entry) {
      return null;
    }
    cursor = entry.parentId ?? null;
  }
  return null;
}

/**
 * 构造会话分支图投影。
 * @param entries 会话全量条目（JSONL 顺序）
 * @returns 分支图节点与当前活动 leaf
 */
export function buildSessionGraph(entries: readonly SessionEntry[]): SessionGraphPayload {
  const byId = new Map<string, SessionEntry>();
  for (const entry of entries) {
    byId.set(entry.id, entry);
  }
  const kept = entries.filter(isGraphEntry);
  if (kept.length === 0) {
    return { nodes: [], currentLeafId: null };
  }
  const keptIds = new Set(kept.map((entry) => entry.id));
  const nodes: SessionGraphNode[] = kept.map((entry) => ({
    id: entry.id,
    parentId: nearestKeptAncestor(entry.parentId, byId, keptIds),
    kind: entry.kind,
    ...(roleOf(entry) ? { role: roleOf(entry) } : {}),
    text: previewOf(entry),
    ...(statusOf(entry) ? { status: statusOf(entry) } : {}),
    branchCount: 1,
    timestamp: entry.timestamp,
  }));
  const childIds = new Map<string, string[]>();
  const nodeById = new Map<string, SessionGraphNode>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
    if (node.parentId) {
      const bucket = childIds.get(node.parentId);
      if (bucket) {
        bucket.push(node.id);
      } else {
        childIds.set(node.parentId, [node.id]);
      }
    }
  }
  // info 自底向上累计末端数：无子节点为 1，否则为子节点之和
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const node = nodes[index]!;
    const children = childIds.get(node.id);
    if (children && children.length > 0) {
      let total = 0;
      for (const childId of children) {
        total += nodeById.get(childId)?.branchCount ?? 0;
      }
      node.branchCount = total;
    }
  }
  // info 当前 leaf 可能落在被跳过的簿记条目上：重挂到最近保留祖先
  const rawLeaf = inferLeaf(entries) ?? null;
  const mappedLeaf =
    rawLeaf && keptIds.has(rawLeaf)
      ? rawLeaf
      : nearestKeptAncestor(rawLeaf, byId, keptIds);
  const currentLeafId = mappedLeaf && nodeById.has(mappedLeaf) ? mappedLeaf : null;
  // info 回退到有子节点的条目时，当前 leaf 本身也是分支末端：沿父链补计一次
  if (currentLeafId && (childIds.get(currentLeafId)?.length ?? 0) > 0) {
    const visited = new Set<string>();
    let cursor: string | null = currentLeafId;
    while (cursor && !visited.has(cursor)) {
      visited.add(cursor);
      const node = nodeById.get(cursor);
      if (!node) {
        break;
      }
      node.branchCount += 1;
      cursor = node.parentId;
    }
  }
  return { nodes, currentLeafId };
}
