/**
 * 上下文报告（来源级 token 归因）
 *
 * 目标：回答「上下文被谁吃满」——按来源（system / 工具定义 / 规则 / 记忆 / 历史 / steer）
 * 给出 token 占比与排序，用于压缩策略调优与用户可解释性。
 */

/** 上下文来源类型 */
export type ContextSourceKind =
  | 'system'
  | 'tools'
  | 'rules'
  | 'memory'
  | 'history'
  | 'steer'
  | 'other';

/** 来源用量 */
export interface ContextSourceUsage {
  /** 来源类型 */
  kind: ContextSourceKind;
  /** 来源标识（文件名 / 工具名 / 规则名等） */
  source: string;
  /** token 数 */
  tokens: number;
}

/** 报告条目 */
export interface ContextReportEntry {
  /** 来源类型 */
  kind: ContextSourceKind;
  /** 来源标识 */
  source: string;
  /** token 数 */
  tokens: number;
  /** 占比（0~1） */
  percent: number;
}

/** 上下文报告 */
export interface ContextReport {
  /** 总 token */
  totalTokens: number;
  /** 明细（按 token 降序） */
  entries: ContextReportEntry[];
  /** 占比最高的来源 */
  topSource?: ContextReportEntry;
  /** 一句话结论 */
  message: string;
}

/**
 * 构建上下文报告
 *
 * @param usages 各来源用量
 * @param options 展示条数上限
 * @returns 上下文报告
 */
export function buildContextReport(
  usages: readonly ContextSourceUsage[],
  options?: { topN?: number },
): ContextReport {
  const totalTokens = usages.reduce((sum, usage) => sum + Math.max(0, usage.tokens), 0);
  const entries: ContextReportEntry[] = usages
    .map((usage) => ({
      kind: usage.kind,
      source: usage.source,
      tokens: Math.max(0, usage.tokens),
      percent: totalTokens > 0 ? Math.max(0, usage.tokens) / totalTokens : 0,
    }))
    .sort((left, right) => right.tokens - left.tokens);

  const limited = typeof options?.topN === 'number' && options.topN > 0
    ? entries.slice(0, options.topN)
    : entries;
  const topSource = entries[0];

  return {
    totalTokens,
    entries: limited,
    ...(topSource ? { topSource } : {}),
    message: topSource
      ? `上下文共 ${totalTokens} token，占用最高来源为「${formatKind(topSource.kind)} / ${topSource.source}」（${Math.round(topSource.percent * 100)}%）`
      : '上下文为空',
  };
}

/**
 * 按来源类型聚合
 *
 * @param usages 各来源用量
 * @returns 类型 → token 的映射
 */
export function aggregateByKind(
  usages: readonly ContextSourceUsage[],
): Record<ContextSourceKind, number> {
  const result: Record<ContextSourceKind, number> = {
    system: 0,
    tools: 0,
    rules: 0,
    memory: 0,
    history: 0,
    steer: 0,
    other: 0,
  };
  for (const usage of usages) {
    result[usage.kind] += Math.max(0, usage.tokens);
  }
  return result;
}

/** 来源类型的中文名 */
function formatKind(kind: ContextSourceKind): string {
  const names: Record<ContextSourceKind, string> = {
    system: '系统提示',
    tools: '工具定义',
    rules: '规则',
    memory: '记忆',
    history: '历史消息',
    steer: '纠偏消息',
    other: '其它',
  };
  return names[kind];
}
