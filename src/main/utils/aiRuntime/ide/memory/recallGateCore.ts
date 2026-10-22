/**
 * 记忆召回配额与可信度过滤
 *
 * 口径：
 * - 召回结果按「相关度 × 可信度」排序，超配额时截断（不报错）；
 * - 低可信度条目不参与召回（避免把不可靠记忆注入上下文）；
 * - 召回总量受 token 预算约束，超出时从尾部截断。
 */

/** 召回条目 */
export interface RecallItem {
  /** 条目 id */
  id: string;
  /** 正文 */
  text: string;
  /** 相关度（0~1） */
  relevance: number;
  /** 可信度（0~1） */
  trust: number;
  /** token 估算 */
  tokens?: number;
}

/** 召回选项 */
export interface RecallOptions {
  /** 最大条数（缺省 8） */
  maxItems?: number;
  /** token 预算（缺省 2000） */
  maxTokens?: number;
  /** 最低可信度（缺省 0.2） */
  minTrust?: number;
}

/** 召回结论 */
export interface RecallResult {
  /** 选中的条目（按综合分降序） */
  selected: RecallItem[];
  /** 因可信度被过滤 */
  filteredByTrust: string[];
  /** 因条数被截断 */
  truncatedByCount: string[];
  /** 因 token 预算被截断 */
  truncatedByBudget: string[];
}

/**
 * 计算综合分（相关度 × 可信度）
 *
 * @param item 召回条目
 * @returns 综合分
 */
export function recallScore(item: RecallItem): number {
  return Math.max(0, item.relevance) * Math.max(0, item.trust);
}

/**
 * 选择召回条目
 *
 * @param items 候选条目
 * @param options 选项
 * @returns 召回结论
 */
export function selectRecallItems(
  items: readonly RecallItem[],
  options: RecallOptions = {},
): RecallResult {
  const maxItems = Math.max(1, options.maxItems ?? 8);
  const maxTokens = Math.max(1, options.maxTokens ?? 2000);
  const minTrust = Math.max(0, options.minTrust ?? 0.2);

  const filteredByTrust: string[] = [];
  const eligible: RecallItem[] = [];
  for (const item of items) {
    if (item.trust < minTrust) {
      filteredByTrust.push(item.id);
      continue;
    }
    eligible.push(item);
  }

  const ranked = [...eligible].sort((left, right) => recallScore(right) - recallScore(left));
  const selected: RecallItem[] = [];
  const truncatedByCount: string[] = [];
  const truncatedByBudget: string[] = [];
  let usedTokens = 0;

  for (const item of ranked) {
    if (selected.length >= maxItems) {
      truncatedByCount.push(item.id);
      continue;
    }
    const tokens = Math.max(0, item.tokens ?? Math.ceil(item.text.length / 4));
    if (usedTokens + tokens > maxTokens) {
      truncatedByBudget.push(item.id);
      continue;
    }
    selected.push(item);
    usedTokens += tokens;
  }

  return { selected, filteredByTrust, truncatedByCount, truncatedByBudget };
}
