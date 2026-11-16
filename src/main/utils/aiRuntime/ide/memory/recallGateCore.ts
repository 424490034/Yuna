/**
 * 记忆召回配额、可信度与任务相关性过滤
 *
 * 口径：
 * - 召回结果按「相关度 × 可信度」排序，超配额时截断（不报错）；
 * - 低可信度条目不参与召回（避免把不可靠记忆注入上下文）；
 * - 与当前任务无词面关联的低相关条目不注入（精度优先，降低 token 预算占用）；
 * - 召回失败一次进入冷却，避免每轮重复付出失败成本；
 * - 召回总量受 token 预算约束，超出时从尾部截断。
 */

/** 召回失败后的默认暂停时长（毫秒）：失败一次后本轮/后续轮直接跳过，冷却结束再重试 */
export const RECALL_FAILURE_PAUSE_MS = 5 * 60_000;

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
  /** 任务相关性（0~1；缺省不参与相关性门控） */
  taskRelevance?: number;
}

/** 召回选项 */
export interface RecallOptions {
  /** 最大条数（缺省 8） */
  maxItems?: number;
  /** token 预算（缺省 2000） */
  maxTokens?: number;
  /** 最低可信度（缺省 0.2） */
  minTrust?: number;
  /** 最低任务相关性（缺省 0：不过滤；仅对声明了 taskRelevance 的条目生效） */
  minRelevance?: number;
}

/** 召回结论 */
export interface RecallResult {
  /** 选中的条目（按综合分降序） */
  selected: RecallItem[];
  /** 因可信度被过滤 */
  filteredByTrust: string[];
  /** 因任务相关性过低被过滤 */
  filteredByRelevance: string[];
  /** 因条数被截断 */
  truncatedByCount: string[];
  /** 因 token 预算被截断 */
  truncatedByBudget: string[];
}

/** 中日韩文字连续段（按双字切分，兼顾中文短语的局部重合） */
const CJK_RUN_PATTERN = /[\u4e00-\u9fa5]+/g;

/** 英文/数字词（长度 ≥2，避免单字符噪声） */
const ASCII_WORD_PATTERN = /[a-z0-9_]{2,}/g;

/**
 * 提取任务相关性词元
 *
 * 英文按词、中文按双字切分：中文短语常无空格分隔，
 * 双字单元能在不做分词的前提下捕捉「构建」「部署」这类局部重合。
 *
 * @param query 当前任务查询
 * @returns 去重后的词元列表
 */
export function taskRelevanceUnits(query: string): string[] {
  const normalized = query.toLowerCase();
  const units = new Set<string>();
  for (const run of normalized.match(CJK_RUN_PATTERN) ?? []) {
    if (run.length === 1) {
      units.add(run);
    }
    for (let index = 0; index + 1 < run.length; index += 1) {
      units.add(run.slice(index, index + 2));
    }
  }
  for (const word of normalized.match(ASCII_WORD_PATTERN) ?? []) {
    units.add(word);
  }
  return [...units];
}

/**
 * 计算文本与任务的词面相关性（0~1）
 *
 * 命中词元数 / 查询词元总数；查询无词元时视为全部相关（无信息可过滤）。
 *
 * @param query 当前任务查询
 * @param text 候选文本（描述与正文合并）
 * @returns 相关性分值
 */
export function taskRelevanceScore(query: string, text: string): number {
  const units = taskRelevanceUnits(query);
  if (units.length === 0) {
    return 1;
  }
  const haystack = text.toLowerCase();
  let matched = 0;
  for (const unit of units) {
    if (haystack.includes(unit)) {
      matched += 1;
    }
  }
  return matched / units.length;
}

/**
 * 召回失败暂停闸（一次失败后冷却期内不再重试）
 *
 * 记录最近一次失败的冷却截止时间；冷却期内的自动召回直接跳过，
 * 不重复调用召回后端，避免每轮都等待同一个失败。
 */
export class RecallFailureGate {
  /** 冷却截止时间（毫秒；0 表示未失败） */
  private retryAt = 0;

  /**
   * 是否处于失败冷却期
   *
   * @param now 时间源（毫秒）
   * @returns 冷却期内为 true
   */
  shouldPause(now: number = Date.now()): boolean {
    return now < this.retryAt;
  }

  /**
   * 记录一次召回失败并开启冷却
   *
   * @param now 时间源（毫秒）
   * @param pauseMs 暂停时长（毫秒；缺省 5 分钟）
   * @returns 冷却截止时间
   */
  markFailure(now: number = Date.now(), pauseMs: number = RECALL_FAILURE_PAUSE_MS): number {
    this.retryAt = now + Math.max(0, pauseMs);
    return this.retryAt;
  }

  /**
   * 清空冷却（新会话/测试重置）
   */
  reset(): void {
    this.retryAt = 0;
  }

  /**
   * 当前冷却截止时间（毫秒；未失败为 0）
   *
   * @returns 截止时间
   */
  retryAtMs(): number {
    return this.retryAt;
  }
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
  const minRelevance = Math.max(0, options.minRelevance ?? 0);

  const filteredByTrust: string[] = [];
  const filteredByRelevance: string[] = [];
  const eligible: RecallItem[] = [];
  for (const item of items) {
    if (item.trust < minTrust) {
      filteredByTrust.push(item.id);
      continue;
    }
    // info 仅对显式声明任务相关性的条目做门控：未声明视为不受限，保持旧调用方行为
    if (
      minRelevance > 0 &&
      item.taskRelevance !== undefined &&
      item.taskRelevance < minRelevance
    ) {
      filteredByRelevance.push(item.id);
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

  return {
    selected,
    filteredByTrust,
    filteredByRelevance,
    truncatedByCount,
    truncatedByBudget,
  };
}
