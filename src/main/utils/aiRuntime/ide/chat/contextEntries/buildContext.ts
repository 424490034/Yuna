/**
 * 上下文派生内核：条目序列 → 发送视图消息序列（纯函数）
 *
 * 口径：处理顺序固定为「压缩 → 裁剪 → steer」——先按压缩记录折叠历史并把摘要投影进发送视图，
 * 再按裁剪记录替换被裁条目的正文，最后把未消费的 steer 以 user 消息追加到序列末尾；
 * 压缩与裁剪都不丢条目（原条目仍留在库中，发送视图只是它们的投影）；
 * 同输入必得同输出（可快照）：不读时钟、不读随机数、不修改入参。 */
import type { ModelMessage } from 'ai';
import { decideBranchFold } from '../../session/branchFoldCore';
import { BUDGET_TRIM_PLACEHOLDER } from './applyBudgetTrim';
import {
  hasNonTextBlocks,
  resolveMessageBlocks,
  toAssistantContent,
  toToolContent,
  toUserContent,
} from './messageBlocks';
import { auditToolPairs } from './toolPairAuditCore';
import {
  isMessageEntry,
  type CompactionContextEntry,
  type ContextEntry,
  type MessageContentBlock,
} from './types';

export { BUDGET_TRIM_PLACEHOLDER };

/** 系统提示在派生视图中的保留 id（非落库条目，仅占位） */
const SYSTEM_VIEW_ID = '__system__';

/** 构建选项 */
export interface BuildContextOptions {
  /** 系统提示（非空时以 system 消息前置到发送视图；provider 级前缀冻结由 stablePrefix 负责） */
  system?: string;
  /** 工具定义（调用方透传用；不参与消息派生） */
  tools?: unknown;
  /** 发送视图最大对话消息数（超出时从尾部保留最新的若干条） */
  maxMessages?: number;
  /** 是否包含工具结果消息（缺省包含；置 false 时 role=tool 的消息不进发送视图） */
  includeToolResults?: boolean;
}

/** 发送视图消息项 */
export interface ContextViewItem {
  /** 来源条目 id（压缩摘要投影挂载压缩条目 id） */
  entryId: string;
  /** 角色 */
  role: 'user' | 'assistant' | 'tool' | 'system';
  /** 正文（发送视图口径） */
  content: string;
  /** 结构化内容块（缺省按正文投影为文本块） */
  blocks?: MessageContentBlock[];
  /** 正文是否已被裁剪占位替换 */
  trimmed: boolean;
  /** 是否为压缩摘要投影 */
  summary: boolean;
}

/** 派生统计 */
export interface BuildContextStats {
  /** 发送视图消息条数 */
  messageCount: number;
  /** 生效的压缩记录数 */
  compactionCount: number;
  /** 被裁剪替换正文的条目数 */
  trimCount: number;
  /** 追加的 steer 消息数 */
  steerCount: number;
}

/** 派生元数据（构建结果与发送视图共用） */
export interface ContextDerivationMeta {
  /** 对最终发送视图有贡献的落库条目 id（按落库顺序） */
  appliedEntryIds: string[];
  /** 被压缩遮蔽的条目 id */
  shadowedEntryIds: string[];
  /** 被裁剪替换正文的条目 id */
  trimmedEntryIds: string[];
  /** 配对断裂的工具调用 id */
  brokenToolPairs: string[];
  /** 统计 */
  stats: BuildContextStats;
}

/** 发送视图（结构化派生结果） */
export interface ContextView extends ContextDerivationMeta {
  /** 发送视图消息项（按发送顺序） */
  items: ContextViewItem[];
}

/** 构建结果 */
export interface BuildContextResult extends ContextDerivationMeta {
  /** 发送视图消息序列 */
  messages: ModelMessage[];
}

/** 裁剪记录（派生过程的中间态）：裁剪条目 id / 被裁条目 id 列表 / 占位文案 */
type TrimRecord = { id: string; targets: readonly string[]; placeholder: string };

/** 构造发送视图消息项 */
function createViewItem(
  entryId: string,
  role: ContextViewItem['role'],
  content: string,
  summary = false,
  blocks?: MessageContentBlock[],
): ContextViewItem {
  return { entryId, role, content, trimmed: false, summary, ...(blocks ? { blocks } : {}) };
}

/** 按压缩记录折叠发送视图（摘要置顶，被覆盖的消息条目遮蔽） */
function foldByCompaction(items: ContextViewItem[], entry: CompactionContextEntry, shadowed: Set<string>): void {
  const anchor = items.findIndex((item) => item.entryId === entry.firstKeptEntryId);
  if (anchor < 0) {
    // info 锚点失配兜底：压缩指向的保留起点不在当前视图（历史残缺/记录滞后/首次压缩为空视图），
    // info 保留全部现有消息并只置顶摘要卡——失配时把已积累上下文折叠成单卡会放大丢失；
    // info 压缩失效仅损失预算收益（上下文反弹），不丢会话上下文
    items.unshift(createViewItem(entry.id, 'user', entry.summary, true));
    return;
  }
  for (const item of items.slice(0, anchor)) {
    if (!item.summary) shadowed.add(item.entryId);
  }
  const kept = items.slice(anchor);
  items.length = 0;
  items.push(createViewItem(entry.id, 'user', entry.summary, true));
  items.push(...kept);
}

/** 应用裁剪记录（只替换正文，不丢消息）：返回被裁条目 id 与生效的裁剪条目 id */
function applyTrimRecords(items: ContextViewItem[], trims: readonly TrimRecord[]): { trimmed: Set<string>; applied: Set<string> } {
  /** 条目 id → 视图下标 */
  const indexById = new Map<string, number>();
  items.forEach((item, index) => {
    if (!indexById.has(item.entryId)) indexById.set(item.entryId, index);
  });
  const trimmed = new Set<string>();
  const applied = new Set<string>();
  for (const trim of trims) {
    let changed = false;
    for (const targetId of trim.targets) {
      const index = indexById.get(targetId);
      if (index === undefined) continue;
      const current = items[index];
      if (current.summary) continue;
      items[index] = { ...current, content: trim.placeholder, trimmed: true, blocks: undefined };
      trimmed.add(targetId);
      changed = true;
    }
    if (changed) {
      applied.add(trim.id);
    }
  }
  return { trimmed, applied };
}

/** 视图项 → 模型消息 */
function toModelMessage(item: ContextViewItem): ModelMessage {
  /** 仅在未被裁剪/摘要替换且存在非文本块时使用结构化内容 */
  const structured =
    !item.trimmed && !item.summary && item.blocks !== undefined && hasNonTextBlocks(item.blocks);
  if (item.role === 'system') {
    return { role: 'system', content: item.content };
  }
  if (item.role === 'assistant') {
    return {
      role: 'assistant',
      content: structured && item.blocks ? toAssistantContent(item.blocks) : item.content,
    };
  }
  if (item.role === 'tool') {
    if (structured && item.blocks) {
      return { role: 'tool', content: toToolContent(item.blocks) };
    }
    // info 纯文本工具条目保持旧投影，结构化条目才展开为 tool-result 块
    return { role: 'tool', content: item.content } as unknown as ModelMessage;
  }
  return {
    role: 'user',
    content: structured && item.blocks ? toUserContent(item.blocks) : item.content,
  };
}

/**
 * 派生发送视图（结构化结果）
 * @param entries 落库条目序列
 * @param options 构建选项
 * @returns 发送视图消息项与派生元数据 */
export function deriveContextView(entries: readonly ContextEntry[], options: BuildContextOptions = {}): ContextView {
  /** 发送视图消息项 */
  const items: ContextViewItem[] = [];
  /** 被压缩遮蔽的条目 id */
  const shadowed = new Set<string>();
  /** 裁剪记录（按落库顺序） */
  const trims: TrimRecord[] = [];
  /** 未消费的 steer 条目（按到达顺序） */
  const steers: Array<{ id: string; content: string }> = [];
  /** 生效的压缩记录数 */
  let compactionCount = 0;

  // info 第一遍：压缩折叠（其余条目类型不产出消息）
  for (const entry of entries) {
    if (isMessageEntry(entry)) {
      items.push(createViewItem(entry.id, entry.role, entry.content, false, resolveMessageBlocks(entry)));
      continue;
    }
    if (entry.kind === 'compaction') {
      compactionCount += 1;
      foldByCompaction(items, entry, shadowed);
      continue;
    }
    if (entry.kind === 'branch_summary') {
      // info 分叉投影走共享判定核心（与会话视图层折叠规则同源；空摘要不生成卡片）
      const decision = decideBranchFold(items, entry, (item) => item.entryId);
      for (const droppedItem of items.slice(decision.kept.length)) {
        if (!droppedItem.summary) {
          shadowed.add(droppedItem.entryId);
        }
      }
      items.length = 0;
      items.push(...decision.kept);
      if (decision.card) {
        items.push(createViewItem(entry.id, 'user', entry.summary, true));
      }
      continue;
    }
    if (entry.kind === 'budget_trim') {
      trims.push({ id: entry.id, targets: entry.trimmedEntryIds, placeholder: entry.placeholder || BUDGET_TRIM_PLACEHOLDER });
      continue;
    }
    if (entry.kind === 'steer' && entry.consumed !== true) {
      steers.push({ id: entry.id, content: entry.content });
    }
  }

  // info 第二遍：裁剪替换正文（只换正文，不丢消息）
  const { trimmed, applied } = applyTrimRecords(items, trims);

  // info 第三遍：未消费的 steer 以 user 消息追加到序列末尾
  for (const steer of steers) {
    items.push(createViewItem(steer.id, 'user', steer.content));
  }

  /** 对话消息项（不含系统提示） */
  let conversation = items;
  if (options.includeToolResults === false) {
    conversation = conversation.filter((item) => item.role !== 'tool');
  }
  const limit = options.maxMessages ?? 0;
  if (limit > 0 && conversation.length > limit) {
    conversation = conversation.slice(-limit);
  }
  /** 最终发送视图消息项 */
  const finalItems: ContextViewItem[] = options.system
    ? [createViewItem(SYSTEM_VIEW_ID, 'system', options.system), ...conversation]
    : conversation;

  // info 对最终发送视图有贡献的条目 id（按落库顺序）
  const contributed = new Set(applied);
  for (const item of finalItems) {
    if (item.entryId !== SYSTEM_VIEW_ID) {
      contributed.add(item.entryId);
    }
  }

  return {
    items: finalItems,
    appliedEntryIds: entries.filter((entry) => contributed.has(entry.id)).map((entry) => entry.id),
    shadowedEntryIds: [...shadowed],
    trimmedEntryIds: [...trimmed],
    brokenToolPairs: auditToolPairs(finalItems, entries),
    stats: { messageCount: finalItems.length, compactionCount, trimCount: trimmed.size, steerCount: steers.length },
  };
}

/**
 * 构建发送视图（条目序列 → 模型消息）
 * @param entries 落库条目序列
 * @param options 构建选项
 * @returns 发送视图消息序列与派生元数据 */
export function buildContext(entries: readonly ContextEntry[], options: BuildContextOptions = {}): BuildContextResult {
  const view = deriveContextView(entries, options);
  return {
    messages: view.items.map(toModelMessage),
    appliedEntryIds: view.appliedEntryIds,
    shadowedEntryIds: view.shadowedEntryIds,
    trimmedEntryIds: view.trimmedEntryIds,
    brokenToolPairs: view.brokenToolPairs,
    stats: view.stats,
  };
}

/**
 * 构建发送视图消息序列（便捷入口）
 * @param entries 落库条目序列
 * @param options 构建选项
 * @returns 发送视图消息序列 */
export function buildContextMessages(entries: readonly ContextEntry[], options: BuildContextOptions = {}): ModelMessage[] {
  return buildContext(entries, options).messages;
}
