/**
 * sessionGraphCore — 会话分支图投影核心。
 *
 * 职责：把会话 JSONL 条目树投影为渲染层可直接布局的最小图数据：
 * - 仅保留对话条目（消息 / 自定义消息 / 分叉摘要 / 压缩摘要）；
 * - 被跳过的簿记条目按最近保留祖先重挂，保证分支结构不因过滤断裂；
 * - 计算每个节点的子树末端数（分支计数）与当前活动 leaf。
 */

import { inferLeaf, type SessionEntry } from './sessionEntriesCore';
import { parseAgentAssistantPayload } from '../chat/structuredAssistantCore';

/** 单条预览正文最大字符数（分支树只用于辨识相邻分支） */
export const SESSION_GRAPH_PREVIEW_CHARS = 240;

/** 子项预览正文最大字符数（展开子项时只示意内容） */
export const SESSION_GRAPH_BLOCK_PREVIEW_CHARS = 160;

/** 消息子项（assistant 内容块投影；不含签名与工具入参） */
export interface SessionGraphBlock {
  /** 子项类型：思考 / 正文 / 工具调用 */
  kind: 'thinking' | 'text' | 'tool';
  /** 展示文本：思考/正文为预览，工具为名称 */
  text: string;
}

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
  /** assistant 消息逐项子项（仅当存在内容块） */
  blocks?: SessionGraphBlock[];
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

/** 读取条目正文预览（优先使用已投影子项，避免展示结构化原始载荷） */
function previewOf(entry: SessionEntry, blocks: readonly SessionGraphBlock[]): string {
  if (entry.kind === 'message' || entry.kind === 'custom_message') {
    if (blocks.length > 0) {
      const visible = blocks.filter((block) => block.kind !== 'thinking');
      const source = visible.length > 0 ? visible : blocks;
      return toPreviewText(source.map((block) => block.text).join(' '));
    }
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

/** 折叠空白并截断为子项单行预览 */
function toBlockPreview(content: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return '';
  }
  if (normalized.length <= SESSION_GRAPH_BLOCK_PREVIEW_CHARS) {
    return normalized;
  }
  return `${normalized.slice(0, SESSION_GRAPH_BLOCK_PREVIEW_CHARS)}…`;
}

/**
 * 投影 assistant 消息的逐项内容块。
 * 优先使用结构化内容块；缺失时解析结构化助手载荷（思考/正文/工具调用），最后回退正文。
 * 只保留类型与预览，跳过签名与工具入参，避免敏感数据外泄。
 * @param entry 会话条目
 * @returns 子项列表；无内容返回空数组
 */
function blocksOf(entry: SessionEntry): SessionGraphBlock[] {
  if (entry.kind !== 'message' || entry.role !== 'assistant') {
    return [];
  }
  const fromBlocks: SessionGraphBlock[] = [];
  for (const block of entry.blocks ?? []) {
    if (block.type === 'thinking') {
      const text = toBlockPreview(block.text);
      if (text) {
        fromBlocks.push({ kind: 'thinking', text });
      }
    } else if (block.type === 'text') {
      const text = toBlockPreview(block.text);
      if (text) {
        fromBlocks.push({ kind: 'text', text });
      }
    } else if (block.type === 'tool-call') {
      const name = String(block.toolName ?? '').trim();
      if (name) {
        fromBlocks.push({ kind: 'tool', text: name });
      }
    }
  }
  if (fromBlocks.length > 0) {
    return fromBlocks;
  }
  // info 结构化助手载荷：思考块 + 正文/工具 parts
  const payload = parseAgentAssistantPayload(entry.content);
  if (payload) {
    const items: SessionGraphBlock[] = [];
    for (const reasoning of payload.reasoning ?? []) {
      const text = toBlockPreview(reasoning.text);
      if (text) {
        items.push({ kind: 'thinking', text });
      }
    }
    for (const part of payload.parts) {
      if (part.type === 'text') {
        const text = toBlockPreview(part.text);
        if (text) {
          items.push({ kind: 'text', text });
        }
      } else if (part.type === 'tool') {
        const name = String(part.name ?? '').trim();
        if (name) {
          items.push({ kind: 'tool', text: name });
        }
      }
    }
    return items;
  }
  const text = toBlockPreview(entry.content);
  return text ? [{ kind: 'text', text }] : [];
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
  const nodes: SessionGraphNode[] = kept.map((entry) => {
    const role = roleOf(entry);
    const status = statusOf(entry);
    const blocks = blocksOf(entry);
    return {
      id: entry.id,
      parentId: nearestKeptAncestor(entry.parentId, byId, keptIds),
      kind: entry.kind,
      ...(role ? { role } : {}),
      text: previewOf(entry, blocks),
      ...(blocks.length > 0 ? { blocks } : {}),
      ...(status ? { status } : {}),
      branchCount: 1,
      timestamp: entry.timestamp,
    };
  });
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
