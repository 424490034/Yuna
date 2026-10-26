// info current 视图层：从 entry 树重建当前分支并折叠压缩/分叉/重置边界（P3.1）
// info JSONL entries 为权威全量；本层产出渲染/模型当前视图（messages[threadId] 派生缓存来源）
import {
  buildBranch,
  type BranchSummaryEntry,
  type BudgetTrimEntry,
  type CompactionEntry,
  type SessionEntry,
} from './sessionEntriesCore';
import { entryToStoreMessage, type SessionStoreMessage } from './sessionStoreCore';

// info 当前视图条目（保留源 entry id，供写路径按渲染下标回指 entry）
export interface CurrentViewItem {
  // info 源 entry id
  entryId: string;
  // info 投影消息
  message: SessionStoreMessage;
}

// info 当前视图（messages 为折叠后消息序列；items 携带源 entry id）
export interface SessionCurrentView {
  // info 折叠后消息条目
  items: CurrentViewItem[];
  // info 投影消息序列
  messages: SessionStoreMessage[];
}

// info 压缩提示元数据（渲染层系统卡片数据源；含 level/compressedCount/keptCount/at 字段）
interface ViewCompactionMeta {
  // info 压缩来源
  level: 'summary' | 'branch';
  // info 被折叠（替换为摘要）的条目数
  compressedCount: number;
  // info 保留原文的条目数
  keptCount: number;
  // info 压缩前 token 数
  tokensBefore?: number;
  // info 死路告警（来自 compaction entry 的 warning；快照丢失也可还原）
  deadEndWarning?: string;
  // info 已被后续压缩取代（历史压缩）：摘要正文降级为占位
  superseded?: boolean;
  // info 压缩发生时间戳
  at: number;
}

// info 构造压缩/分叉摘要投影消息（id 沿用 entry id；meta.compaction 供渲染层识别系统卡片）
function buildSummaryMessage(
  entry: CompactionEntry | BranchSummaryEntry,
  options: {
    /** 摘要正文（历史压缩降级时传空串） */
    summary: string;
    /** 摘要层级 */
    level: 'summary' | 'branch';
    /** 被折叠条目数 */
    compressedCount: number;
    /** 保留条目数 */
    keptCount: number;
    /** 压缩前 token 数 */
    tokensBefore?: number;
    /** 已被后续压缩取代（历史压缩）：摘要正文降级为占位 */
    superseded?: boolean;
  },
): CurrentViewItem {
  const meta: ViewCompactionMeta = {
    level: options.level,
    compressedCount: options.compressedCount,
    keptCount: options.keptCount,
    ...(options.tokensBefore !== undefined ? { tokensBefore: options.tokensBefore } : {}),
    // info 死路告警来自压缩标记（entry.warning），使卡片告警可从磁盘还原
    ...(entry.kind === 'compaction' && entry.warning ? { deadEndWarning: entry.warning } : {}),
    ...(options.superseded !== undefined ? { superseded: options.superseded } : {}),
    at: entry.timestamp,
  };
  return {
    entryId: entry.id,
    message: {
      id: entry.id,
      role: 'user',
      content: options.summary,
      meta: { compaction: meta },
    },
  };
}

// info 沿当前分支折叠为当前视图（compaction 保留 firstKeptEntryId 起尾部；branch_summary 保留到分叉点；reset_boundary 清空）
/** 应用预算裁剪记录：按 entry id 覆盖正文（条目链与原文保留） */
function applyBudgetTrims(
  items: CurrentViewItem[],
  trims: readonly BudgetTrimEntry[],
): CurrentViewItem[] {
  if (trims.length === 0) {
    return items;
  }
  const indexById = new Map<string, number>();
  items.forEach((item, index) => {
    if (!indexById.has(item.entryId)) {
      indexById.set(item.entryId, index);
    }
  });
  for (const trim of trims) {
    for (const change of trim.changes) {
      const index = indexById.get(change.entryId);
      if (index === undefined) {
        continue;
      }
      items[index] = {
        ...items[index],
        message: { ...items[index].message, content: change.content },
      };
    }
  }
  return items;
}

export function deriveCurrentView(entries: readonly SessionEntry[]): SessionCurrentView {
  const branch = buildBranch(entries);
  let items: CurrentViewItem[] = [];
  /** 预算裁剪记录（追加式，最后统一覆盖正文） */
  const trims: BudgetTrimEntry[] = [];
  for (const entry of branch) {
    if (entry.kind === 'message' || entry.kind === 'custom_message') {
      items.push({ entryId: entry.id, message: entryToStoreMessage(entry) });
      continue;
    }
    if (entry.kind === 'compaction') {
      // info 折叠：保留 firstKeptEntryId 及其后尾部，摘要置顶
      const idx = items.findIndex((it) => it.entryId === entry.firstKeptEntryId);
      // info 未命中锚点：按压缩边界折叠（保留尾部为空），避免压缩静默失效导致上下文反弹
      const kept = idx >= 0 ? items.slice(idx) : [];
      const dropped = items.length - kept.length;
      items = [
        buildSummaryMessage(entry, {
          summary: entry.summary,
          level: 'summary',
          compressedCount: dropped,
          keptCount: kept.length,
          tokensBefore: entry.tokensBefore,
          // info 折叠视图只保留活动压缩的摘要，历史压缩已被折叠掉
          superseded: false,
        }),
        ...kept,
      ];
      continue;
    }
    if (entry.kind === 'branch_summary') {
      // info 分叉：保留到分叉点（parentId）为止，摘要接在其后；parentId 为 null 视为从根分叉（丢弃全部）
      const idx = entry.parentId ? items.findIndex((it) => it.entryId === entry.parentId) : -1;
      const kept = idx >= 0 ? items.slice(0, idx + 1) : entry.parentId ? items : [];
      const dropped = items.length - kept.length;
      // info 编辑重发等空分叉：无摘要或未丢弃消息时不生成压缩卡
      if (!entry.summary.trim()) {
        items = kept;
        continue;
      }
      items = [
        ...kept,
        buildSummaryMessage(entry, {
          summary: entry.summary,
          level: 'branch',
          compressedCount: dropped,
          keptCount: kept.length,
          superseded: false,
        }),
      ];
      continue;
    }
    if (entry.kind === 'reset_boundary') {
      // info 重置边界：丢弃其之前全部
      items = [];
      continue;
    }
    if (entry.kind === 'budget_trim') {
      trims.push(entry);
      continue;
    }
    // info 其余标记类 entry（model_change / label 等）不参与消息投影
  }
  const trimmedItems = applyBudgetTrims(items, trims);
  return { items: trimmedItems, messages: trimmedItems.map((it) => it.message) };
}

// info 全量视图（transcript）：压缩/分叉区间不折叠，原消息与摘要卡按分支顺序内联
// info UI 恒用此视图（用户可查看完整对话记录）；模型上下文仍用 deriveCurrentView 折叠
export interface SessionTranscriptView {
  // info 全量条目（保留源 entry id）
  items: CurrentViewItem[];
  // info 投影消息序列（含内联摘要卡）
  messages: SessionStoreMessage[];
}

/**
 * 派生全量视图：不做任何折叠或截断。
 * - compaction：原消息全保留，摘要卡内联于压缩点
 * - branch_summary：原消息全保留，分叉摘要卡内联
 * - reset_boundary：原消息全保留（标记暂不投影）
 * - 其余标记类 entry 不参与消息投影
 */
export function deriveTranscriptView(entries: readonly SessionEntry[]): SessionTranscriptView {
  const branch = buildBranch(entries);
  const items: CurrentViewItem[] = [];
  /** 预算裁剪记录（全量视图同样按记录覆盖正文） */
  const trims: BudgetTrimEntry[] = [];
  // info 活动压缩（分支上最后一次压缩）：其摘要保留真实正文，
  // info 历史压缩的摘要降级为占位，避免多次压缩的线程重复展示大段摘要
  let latestCompactionId: string | undefined;
  for (const entry of branch) {
    if (entry.kind === 'compaction') {
      latestCompactionId = entry.id;
    }
  }
  for (const entry of branch) {
    if (entry.kind === 'message' || entry.kind === 'custom_message') {
      items.push({ entryId: entry.id, message: entryToStoreMessage(entry) });
      continue;
    }
    if (entry.kind === 'compaction') {
      // info 全量下按 firstKeptEntryId 计被覆盖条数（卡片文案口径与折叠视图一致）
      const beforeCount = items.length;
      const keptIdx = items.findIndex((it) => it.entryId === entry.firstKeptEntryId);
      const dropped = keptIdx >= 0 ? keptIdx : beforeCount;
      const kept = Math.max(0, beforeCount - dropped);
      const superseded = latestCompactionId !== undefined && entry.id !== latestCompactionId;
      items.push(
        buildSummaryMessage(entry, {
          summary: superseded ? '' : entry.summary,
          level: 'summary',
          compressedCount: dropped,
          keptCount: kept,
          tokensBefore: entry.tokensBefore,
          superseded,
        }),
      );
      continue;
    }
    if (entry.kind === 'branch_summary') {
      // info 全量下不截断，分叉摘要卡内联于分叉点之后
      const beforeCount = items.length;
      const forkIdx = entry.parentId ? items.findIndex((it) => it.entryId === entry.parentId) : -1;
      const kept = forkIdx >= 0 ? forkIdx + 1 : beforeCount;
      const dropped = Math.max(0, beforeCount - kept);
      // info 全量视图同样不为空分叉生成压缩卡
      if (!entry.summary.trim()) {
        continue;
      }
      items.push(
        buildSummaryMessage(entry, {
          summary: entry.summary,
          level: 'branch',
          compressedCount: dropped,
          keptCount: Math.max(0, kept),
          superseded: false,
        }),
      );
      continue;
    }
    if (entry.kind === 'reset_boundary') {
      // info 全量视图不做丢弃，边界前消息仍可见
      continue;
    }
    if (entry.kind === 'budget_trim') {
      trims.push(entry);
      continue;
    }
    // info 其余标记类 entry（model_change / label 等）不参与消息投影
  }
  const trimmedItems = applyBudgetTrims(items, trims);
  return { items: trimmedItems, messages: trimmedItems.map((it) => it.message) };
}
