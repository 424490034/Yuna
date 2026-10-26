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

/** 消息最小形状（用于按消息拆分来源用量） */
export interface ContextMessageLike {
  /** 消息 id */
  id?: string;
  /** 角色 */
  role: string;
  /** 正文 */
  content: string;
  /** 结构化附加字段 */
  parts?: unknown[];
}

/** 角色到来源类型的映射 */
const ROLE_KIND: Record<string, ContextSourceKind> = {
  system: 'system',
  tool: 'tools',
  user: 'history',
  assistant: 'history',
};

/**
 * 按消息拆分来源用量
 *
 * @param messages 消息序列
 * @param countTokens 单条计量函数
 * @param options 条数上限
 * @returns 来源用量（按 token 降序）
 */
export function buildMessageUsages(
  messages: readonly ContextMessageLike[],
  countTokens: (message: ContextMessageLike) => number,
  options?: { topN?: number },
): ContextSourceUsage[] {
  const usages: ContextSourceUsage[] = messages.map((message, index) => ({
    kind: ROLE_KIND[message.role] ?? 'other',
    source: `${message.id ? `${message.id} ` : ''}#${index + 1} ${message.role}`,
    tokens: Math.max(0, countTokens(message)),
  }));
  usages.sort((left, right) => right.tokens - left.tokens);
  const limit = options?.topN;
  return typeof limit === 'number' && limit > 0 ? usages.slice(0, limit) : usages;
}

/** 来源类型单行展示名 */
function formatKindLabel(kind: ContextSourceKind): string {
  return formatKind(kind);
}

/**
 * 格式化来源报告为多行文本
 *
 * @param report 上下文报告
 * @returns 多行文本
 */
export function formatContextSourceReport(report: ContextReport): string {
  const lines = [report.message];
  for (const entry of report.entries) {
    lines.push(
      `- ${formatKindLabel(entry.kind)} · ${entry.source}：${entry.tokens} token（${Math.round(entry.percent * 100)}%）`,
    );
  }
  return lines.join('\n');
}

// ─── 上下文占用分解与文本报告 ───

/** 分解分类 */
export interface ContextBreakdownCategory {
  /** 分类名（展示用） */
  label: string;
  /** token 数 */
  tokens: number;
}

/** 上下文占用分解 */
export interface ContextBreakdown {
  /** 上下文窗口 */
  contextWindow: number;
  /** 已用 token */
  usedTokens: number;
  /** 分类明细 */
  categories: ContextBreakdownCategory[];
  /** 自动压缩预留缓冲 */
  autoCompactBufferTokens: number;
  /** 剩余可用 */
  freeTokens: number;
}

/**
 * 计算上下文占用分解
 *
 * @param input 分解输入
 * @returns 分解结果（剩余量不小于 0）
 */
export function computeContextBreakdown(input: {
  contextWindow: number;
  usedTokens: number;
  categories: readonly ContextBreakdownCategory[];
  autoCompactBufferTokens?: number;
}): ContextBreakdown {
  const autoCompactBufferTokens = Math.max(0, input.autoCompactBufferTokens ?? 0);
  const window = Math.max(0, input.contextWindow);
  const freeTokens = Math.max(0, window - Math.max(0, input.usedTokens) - autoCompactBufferTokens);
  return {
    contextWindow: window,
    usedTokens: Math.max(0, input.usedTokens),
    categories: [...input.categories],
    autoCompactBufferTokens,
    freeTokens,
  };
}

/** 分解偏差告警相对阈值（本地合计与锚定总量偏差占比） */
const BREAKDOWN_DRIFT_WARN_RATIO = 0.1;

/** 分解偏差告警绝对下限（token），防小总量误报 */
const BREAKDOWN_DRIFT_WARN_FLOOR_TOKENS = 64;

/**
 * 判定分解偏差是否超阈值（一致性校验，防口径漂移）
 *
 * @param localSum 六类目本地估算合计
 * @param anchoredTotal usage 锚定 usedTokens
 * @returns 偏差超过 max(绝对下限, 总量×相对阈值) 时为 true
 */
export function isContextBreakdownDriftOverThreshold(
  localSum: number,
  anchoredTotal: number,
): boolean {
  const deviation = Math.abs(localSum - anchoredTotal);
  return deviation > Math.max(
    BREAKDOWN_DRIFT_WARN_FLOOR_TOKENS,
    Math.max(0, anchoredTotal) * BREAKDOWN_DRIFT_WARN_RATIO,
  );
}

/**
 * 按本地估算占比把锚定总量分摊到各类目（展示层 Σ类目 == 总量）
 *
 * 口径：usage 锚定 usedTokens 为权威总量，各类目按本地估算占比向下取整分摊，
 * 余数（小于类目数）归入最大本地估算类目；本地估算全为零时总量归入首类目。
 *
 * @param input 分摊输入
 * @returns 分摊后类目（合计恒等于总量，±0 舍入误差）
 */
export function allocateContextCategories(input: {
  total: number;
  categories: readonly ContextBreakdownCategory[];
}): ContextBreakdownCategory[] {
  const total = Math.max(0, Math.floor(input.total));
  const safeCategories = input.categories.map((category) => ({
    label: category.label,
    tokens: Math.max(0, Math.floor(category.tokens)),
  }));
  const localSum = safeCategories.reduce((sum, category) => sum + category.tokens, 0);
  if (total === 0) {
    return safeCategories.map((category) => ({ label: category.label, tokens: 0 }));
  }
  if (localSum <= 0) {
    // 本地估算全为零：总量整体归入首类目（system），保证合计恒等于总量
    return safeCategories.map((category, index) => ({
      label: category.label,
      tokens: index === 0 ? total : 0,
    }));
  }
  const floored = safeCategories.map((category) => ({
    label: category.label,
    tokens: Math.floor((category.tokens * total) / localSum),
  }));
  // 余数 = 总量 - 各类目向下取整合计（非负且小于类目数）
  const remainder = total - floored.reduce((sum, category) => sum + category.tokens, 0);
  let largestIndex = 0;
  for (let i = 1; i < safeCategories.length; i += 1) {
    if (safeCategories[i].tokens > safeCategories[largestIndex].tokens) {
      largestIndex = i;
    }
  }
  return floored.map((category, index) => ({
    label: category.label,
    tokens: index === largestIndex ? category.tokens + remainder : category.tokens,
  }));
}

/** ASCII 进度条宽度 */
const ASCII_BAR_WIDTH = 10;

/**
 * 渲染 ASCII 进度条
 *
 * @param fraction 占比（0~1，越界夹取）
 * @param width 宽度
 * @returns 形如 `█████░░░░░` 的字符串
 */
export function renderAsciiBar(fraction: number, width = ASCII_BAR_WIDTH): string {
  const safeWidth = Math.max(1, Math.floor(width));
  const clamped = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
  const filled = Math.round(clamped * safeWidth);
  return '█'.repeat(filled) + '░'.repeat(safeWidth - filled);
}

/**
 * 构建上下文报告文本
 *
 * 口径：窗口 + 分类条 + 自动压缩缓冲 + 剩余；无模型或窗口为 0 时给出不可用说明。
 *
 * @param breakdown 占用分解（null 表示不可用）
 * @returns 多行报告文本
 */
export function buildContextReportText(breakdown: ContextBreakdown | null): string {
  if (!breakdown || breakdown.contextWindow <= 0) {
    return 'Context usage is unavailable: no model is selected for this session.';
  }
  const usedPct = Math.round((breakdown.usedTokens / breakdown.contextWindow) * 100);
  const lines = [`Context window: ${breakdown.contextWindow} tokens (${usedPct}% used)`];
  for (const category of breakdown.categories) {
    if (category.tokens <= 0) {
      continue;
    }
    const fraction = category.tokens / breakdown.contextWindow;
    lines.push(`  ${category.label.padEnd(16)} ${renderAsciiBar(fraction)}  ${category.tokens} tokens`);
  }
  if (breakdown.autoCompactBufferTokens > 0) {
    const fraction = breakdown.autoCompactBufferTokens / breakdown.contextWindow;
    lines.push(
      `  ${'Auto-compact buf'.padEnd(16)} ${renderAsciiBar(fraction)}  ${breakdown.autoCompactBufferTokens} tokens`,
    );
  }
  if (breakdown.freeTokens > 0) {
    const fraction = breakdown.freeTokens / breakdown.contextWindow;
    lines.push(`  ${'Free'.padEnd(16)} ${renderAsciiBar(fraction)}  ${breakdown.freeTokens} tokens`);
  }
  return lines.join('\n');
}
