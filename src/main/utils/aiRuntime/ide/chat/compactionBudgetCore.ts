/**
 * compactionBudgetCore — 压缩预算一次扫描复算核心。
 *
 * 口径：历史消息的分词估算只在构建时全量扫描一次；后续各压缩阶段
 * （工具结果裁剪 / superseded 裁剪 / L1 收紧 / deep trim / 丢条）仅对
 * 发生变更的条目重算，区间总量与前缀由累计表 O(1) 复算。
 */
import {
  resolveUnknownImageTokens,
  type ImageTokenTarget,
} from '../../core/imageTokensCore';

/** 默认保留尾部 token 预算（与主压缩保留口径同值） */
const DEFAULT_RETAIN_BUDGET_TOKENS = 20_000;

/** 默认图片 low-detail 下限 token */
const DEFAULT_IMAGE_TOKENS = 256;

/** 预算条目的 usage 锚（结构同历史锚） */
export interface CompactionBudgetUsage {
  /** 请求输入总量 */
  inputTokens: number;
  /** 缓存读取量 */
  cacheReadTokens: number;
  /** 缓存写入量 */
  cacheWriteTokens: number;
}

/** 预算条目形状（与压缩历史最小同构） */
export interface CompactionBudgetItem {
  /** 消息角色 */
  role: string;
  /** 正文 */
  content: string;
  /** 多模态附加字段 */
  parts?: readonly unknown[];
  /** 轮次用量锚 */
  usage?: CompactionBudgetUsage;
}

/** 预算构建入参 */
export interface CreateCompactionBudgetInput<T extends CompactionBudgetItem> {
  /** 初始历史消息 */
  items: readonly T[];
  /** 单条文本分词估算（测试可注入） */
  estimateText: (text: string) => number;
  /** 图片固定 token 档（缺省 256；提供 imageTokenTarget 且命中 provider 规则时被覆盖） */
  imageTokens?: number;
  /** provider/model 身份：命中已确认规则时按厂商图片计费口径计入 image_ref */
  imageTokenTarget?: ImageTokenTarget;
  /** 保留尾部预算（缺省 20000） */
  retainBudgetTokens?: number;
}

/** 压缩 token 预算句柄 */
export interface CompactionTokenBudget<T extends CompactionBudgetItem> {
  /** 当前总 token */
  totalTokens(): number;
  /** 单条 token */
  tokensOf(index: number): number;
  /** 同步最新历史（仅重算变更条目） */
  reconcile(items: readonly T[]): void;
  /** 锚定 token：有 usage 锚取锚 + 尾部；无锚取总量 + 非消息前缀 */
  anchoredTokens(nonMessagePrefixTokens?: number): number;
  /** 非消息前缀 token（锚总量减锚前历史） */
  prefixTokens(): number;
  /** 保留尾部起点（token 预算制） */
  retainStart(recentKeep: number, tokenLimit: number): number;
}

/** 判定 usage 锚是否可用（三字段和为正有限数） */
function isUsableUsage(usage: CompactionBudgetUsage | undefined): usage is CompactionBudgetUsage {
  if (!usage) {
    return false;
  }
  const total = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return Number.isFinite(total) && total > 0;
}

/** 统计条目中的图片引用数 */
function countImageParts(parts: readonly unknown[] | undefined): number {
  if (!parts) {
    return 0;
  }
  let count = 0;
  for (const part of parts) {
    if (part && typeof part === 'object' && (part as { kind?: unknown }).kind === 'image_ref') {
      count += 1;
    }
  }
  return count;
}

/**
 * 创建压缩 token 预算：构建时完成唯一一次全量分词。
 * @param input 初始历史与估算器
 * @returns 预算句柄
 */
export function createCompactionTokenBudget<T extends CompactionBudgetItem>(
  input: CreateCompactionBudgetInput<T>,
): CompactionTokenBudget<T> {
  // info 优先按目标 provider 的未知尺寸预算计价；未知 provider 回退固定档
  const imageTokens =
    resolveUnknownImageTokens(input.imageTokenTarget) ??
    input.imageTokens ??
    DEFAULT_IMAGE_TOKENS;
  const retainBudgetTokens = input.retainBudgetTokens ?? DEFAULT_RETAIN_BUDGET_TOKENS;
  let items: readonly T[] = input.items;
  const tokenByIndex: number[] = items.map((item) =>
    input.estimateText(item.content) + countImageParts(item.parts) * imageTokens,
  );
  let prefix: number[] = buildPrefix(tokenByIndex);

  /** 计算单条 token（正文 + 图片档：provider 规则优先，缺省固定档） */
  const estimateItem = (item: T): number =>
    input.estimateText(item.content) + countImageParts(item.parts) * imageTokens;

  /** 查找最后一条可用 usage 锚下标；无锚返回 -1 */
  const findAnchorIndex = (): number => {
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index];
      if (item.role === 'assistant' && isUsableUsage(item.usage)) {
        return index;
      }
    }
    return -1;
  };

  const budget: CompactionTokenBudget<T> = {
    totalTokens: () => prefix[items.length] ?? 0,
    tokensOf: (index: number) => tokenByIndex[index] ?? 0,
    reconcile: (nextItems: readonly T[]) => {
      let firstChanged = -1;
      const length = Math.max(items.length, nextItems.length);
      for (let index = 0; index < length; index += 1) {
        const next = nextItems[index];
        const prev = items[index];
        // info 同一内容与同一 parts 引用直接复用，避免重复分词
        if (next && prev && next.content === prev.content && next.parts === prev.parts) {
          continue;
        }
        if (firstChanged < 0) {
          firstChanged = index;
        }
        tokenByIndex[index] = next ? estimateItem(next) : 0;
      }
      tokenByIndex.length = nextItems.length;
      items = nextItems;
      if (firstChanged >= 0) {
        prefix = buildPrefix(tokenByIndex, firstChanged);
      }
    },
    anchoredTokens: (nonMessagePrefixTokens = 0) => {
      const anchorIndex = findAnchorIndex();
      if (anchorIndex < 0) {
        return budget.totalTokens() + Math.max(0, nonMessagePrefixTokens);
      }
      const anchor = items[anchorIndex].usage as CompactionBudgetUsage;
      return anchor.inputTokens + ((prefix[items.length] ?? 0) - (prefix[anchorIndex] ?? 0));
    },
    prefixTokens: () => {
      const anchorIndex = findAnchorIndex();
      if (anchorIndex < 0) {
        return 0;
      }
      const anchor = items[anchorIndex].usage as CompactionBudgetUsage;
      return Math.max(0, anchor.inputTokens - (prefix[anchorIndex] ?? 0));
    },
    retainStart: (recentKeep: number, tokenLimit: number) => {
      if (items.length === 0) {
        return 0;
      }
      // info 保留预算：固定上限与阈值比例取较小，保证小窗下留出压缩空间
      const retainBudget = Math.max(
        1,
        Math.min(retainBudgetTokens, Math.floor(tokenLimit * 0.4)),
      );
      let acc = 0;
      let start = items.length - 1;
      for (let i = 0; i < recentKeep && items.length - 1 - i >= 0; i += 1) {
        const index = items.length - 1 - i;
        const tokens = budget.tokensOf(index);
        // info 首条恒保留；其后累计超预算即停
        if (i > 0 && acc + tokens > retainBudget) {
          break;
        }
        acc += tokens;
        start = index;
      }
      // info 前移到 user 消息边界；找不到则回退 token 起点
      for (let index = start; index < items.length; index += 1) {
        if (items[index].role === 'user') {
          start = index;
          break;
        }
      }
      return Math.max(0, Math.min(start, items.length - 1));
    },
  };
  return budget;
}

/** 构建前缀累计表；指定起点时只重算该点之后 */
function buildPrefix(tokenByIndex: readonly number[], fromIndex = 0): number[] {
  const prefix = new Array<number>(tokenByIndex.length + 1).fill(0);
  for (let index = 0; index < fromIndex; index += 1) {
    prefix[index + 1] = (prefix[index] ?? 0) + (tokenByIndex[index] ?? 0);
  }
  for (let index = Math.max(0, fromIndex); index < tokenByIndex.length; index += 1) {
    prefix[index + 1] = (prefix[index] ?? 0) + (tokenByIndex[index] ?? 0);
  }
  return prefix;
}
