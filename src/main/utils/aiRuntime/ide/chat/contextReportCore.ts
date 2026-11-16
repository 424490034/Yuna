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

// ─── 提示词来源分类报告（系统主体 / 指令文件 / 技能 / 工具 / 动态段） ───

/** 提示词来源报告的类别 id（展示顺序固定） */
export type ContextPromptSectionId =
  | 'system-prompt'
  | 'instruction-files'
  | 'skills'
  | 'tools'
  | 'dynamic';

/** 提示词段归属的报告类别 */
export type ContextPromptSegmentSection = 'system-prompt' | 'dynamic';

/** 指令文件/技能来源类别 */
export type ContextPromptSourceCategory = 'instruction-files' | 'skills';

/** 系统提示段（用于定位来源与去重计费） */
export interface ContextPromptSegment {
  /** 段 id（来源用它声明归属） */
  id: string;
  /** 段展示名 */
  label: string;
  /** 有效提示词文本 */
  text: string;
  /** 段 token 估算 */
  tokens: number;
  /** 段归属的报告类别 */
  section: ContextPromptSegmentSection;
}

/** 待归因的指令文件/技能来源 */
export interface ContextPromptSource {
  /** 来源 id（同类内重复只计一次） */
  id: string;
  /** 来源类别 */
  category: ContextPromptSourceCategory;
  /** 展示名 */
  label: string;
  /** 文件路径（可选） */
  path?: string;
  /** 声明所在段 id */
  segmentId: string;
  /** 构建时写入 system 的精确片段 */
  fragment: string;
  /** 片段 token 估算 */
  tokens: number;
}

/** 工具定义来源 */
export interface ContextPromptToolSource {
  /** 工具名 */
  name: string;
  /** token 估算 */
  tokens: number;
}

/** 提示词来源报告输入 */
export interface ContextPromptSourceInput {
  /** 系统提示段（含动态段） */
  segments: readonly ContextPromptSegment[];
  /** 指令文件/技能来源 */
  sources: readonly ContextPromptSource[];
  /** 工具定义 */
  tools: readonly ContextPromptToolSource[];
  /** 工具定义整体预算（缺省按明细合计；用于保证跨类别总量不超过实际注入量） */
  toolsBudget?: number;
}

/** 提示词来源报告条目 */
export interface ContextPromptSourceItem {
  /** 条目 id */
  id: string;
  /** 展示名 */
  label: string;
  /** token 估算 */
  tokens: number;
  /** 文件路径（可选） */
  path?: string;
  /** 在 system 中的位置（如 system #2 (project)） */
  position?: string;
  /** 从 system 文本中移出的位置标记 */
  markers?: string[];
}

/** 提示词来源报告分类 */
export interface ContextPromptSourceSection {
  /** 分类 id */
  id: ContextPromptSectionId;
  /** 分类展示名 */
  label: string;
  /** 分类 token 合计 */
  tokens: number;
  /** 分类明细 */
  items: ContextPromptSourceItem[];
}

/** 提示词来源报告 */
export interface ContextPromptSourceReport {
  /** 分类明细（固定五类） */
  sections: ContextPromptSourceSection[];
  /** 构建后改写或来源无法定位的提示 */
  notices: string[];
  /** 归因是否完整 */
  complete: boolean;
}

/** 报告分类展示顺序与中文名 */
const PROMPT_SECTION_LABELS: ReadonlyArray<{
  id: ContextPromptSectionId;
  label: string;
}> = [
  { id: 'system-prompt', label: '系统提示主体' },
  { id: 'instruction-files', label: '指令文件' },
  { id: 'skills', label: '技能' },
  { id: 'tools', label: '工具定义' },
  { id: 'dynamic', label: '其他动态段' },
];

/** 来源类别展示名 */
const PROMPT_SOURCE_LABELS: Record<ContextPromptSourceCategory, string> = {
  'instruction-files': '指令文件',
  skills: '技能',
};

/** 已定位的候选来源片段 */
interface ContextPromptClaim {
  /** 来源定义 */
  source: ContextPromptSource;
  /** 所在段下标 */
  segmentIndex: number;
  /** 片段起点 */
  start: number;
  /** 片段终点（exclusive） */
  end: number;
  /** 参与计费的 token（已按段预算收缩） */
  tokens: number;
}

/** 统计片段在文本中的出现次数 */
function countPromptFragment(text: string, fragment: string): number {
  if (!fragment) {
    return 0;
  }
  let count = 0;
  let cursor = text.indexOf(fragment);
  while (cursor >= 0) {
    count += 1;
    cursor = text.indexOf(fragment, cursor + fragment.length);
  }
  return count;
}

/** 来源去重键：同一文件/同类只保留首次出现 */
function promptSourceIdentity(source: ContextPromptSource): string {
  return `${source.category}\u0001${source.path ?? source.label}`;
}

/**
 * 按段预算收缩 token 列表（仅在合计超预算时按最大余数法等比下调）
 *
 * @param tokens 原始 token 列表
 * @param budget 段预算
 * @returns 收缩后的 token 列表（合计不超过预算）
 */
function fitPromptTokens(tokens: readonly number[], budget: number): number[] {
  const safeBudget = Math.max(0, Math.floor(budget));
  const safeTokens = tokens.map((token) => Math.max(0, Math.floor(token)));
  const sum = safeTokens.reduce((total, token) => total + token, 0);
  if (sum <= safeBudget) {
    return safeTokens;
  }
  if (safeBudget === 0) {
    return safeTokens.map(() => 0);
  }
  const scaled = safeTokens.map((token, index) => {
    const exact = (token * safeBudget) / sum;
    return { index, tokens: Math.floor(exact), remainder: exact - Math.floor(exact) };
  });
  const remainder = safeBudget - scaled.reduce((total, item) => total + item.tokens, 0);
  const ranked = [...scaled].sort((left, right) => right.remainder - left.remainder || left.index - right.index);
  for (let index = 0; index < remainder; index += 1) {
    ranked[index % ranked.length].tokens += 1;
  }
  return scaled.map((item) => item.tokens);
}

/**
 * 构建提示词来源分类报告
 *
 * 去重口径：
 * - 同一类别同一路径（无路径则同标签）只计首次出现；
 * - 同一片段只归属一个类别，重复/重叠/被移动的片段一律不归因，保留在系统主体计费；
 * - 每个段内归因 token 合计不超过段预算，跨类别总量不超过实际注入量。
 *
 * @param input 段、来源与工具定义
 * @returns 五类来源报告
 */
export function buildContextSourceReport(input: ContextPromptSourceInput): ContextPromptSourceReport {
  const segmentIndexById = new Map<string, number>();
  input.segments.forEach((segment, index) => {
    segmentIndexById.set(segment.id, index);
  });

  const seenIdentities = new Set<string>();
  const candidates: ContextPromptClaim[] = [];
  let unattributedCount = 0;
  for (const source of input.sources) {
    const identity = promptSourceIdentity(source);
    if (seenIdentities.has(identity)) {
      continue;
    }
    seenIdentities.add(identity);
    if (!source.fragment) {
      unattributedCount += 1;
      continue;
    }
    const segmentIndex = segmentIndexById.get(source.segmentId);
    if (segmentIndex === undefined) {
      unattributedCount += 1;
      continue;
    }
    const segment = input.segments[segmentIndex];
    const localCount = countPromptFragment(segment.text, source.fragment);
    const totalCount = input.segments.reduce(
      (count, item) => count + countPromptFragment(item.text, source.fragment),
      0,
    );
    if (localCount !== 1 || totalCount !== 1) {
      unattributedCount += 1;
      continue;
    }
    const start = segment.text.indexOf(source.fragment);
    candidates.push({
      source,
      segmentIndex,
      start,
      end: start + source.fragment.length,
      tokens: Math.max(0, Math.floor(source.tokens)),
    });
  }

  // 同段内重叠候选互相排斥：任何重叠都不得归因，避免同一内容重复计费
  const claimedBySegment = new Map<number, ContextPromptClaim[]>();
  for (const claim of candidates) {
    const overlaps = candidates.some(
      (other) =>
        other !== claim &&
        other.segmentIndex === claim.segmentIndex &&
        claim.start < other.end &&
        claim.end > other.start,
    );
    if (overlaps) {
      unattributedCount += 1;
      continue;
    }
    const list = claimedBySegment.get(claim.segmentIndex) ?? [];
    list.push(claim);
    claimedBySegment.set(claim.segmentIndex, list);
  }

  // 段内 token 收缩：保证归因合计不超过段自身预算
  for (const [segmentIndex, claims] of claimedBySegment) {
    const segment = input.segments[segmentIndex];
    const fitted = fitPromptTokens(
      claims.map((claim) => claim.tokens),
      segment.tokens,
    );
    claims.forEach((claim, index) => {
      claim.tokens = fitted[index];
    });
    claims.sort((left, right) => left.start - right.start);
  }

  const sectionItems = new Map<ContextPromptSectionId, ContextPromptSourceItem[]>();
  for (const { id } of PROMPT_SECTION_LABELS) {
    sectionItems.set(id, []);
  }

  input.segments.forEach((segment, segmentIndex) => {
    const claims = claimedBySegment.get(segmentIndex) ?? [];
    const claimedTokens = claims.reduce((sum, claim) => sum + claim.tokens, 0);
    const remaining = Math.max(0, Math.floor(segment.tokens) - claimedTokens);
    const markers = claims.map(
      (claim) =>
        `[→ ${PROMPT_SOURCE_LABELS[claim.source.category]}: ${claim.source.label}]`,
    );
    const item: ContextPromptSourceItem = {
      id: `segment-${segment.id}`,
      label: `System #${segmentIndex + 1} (${segment.label})`,
      tokens: remaining,
      ...(markers.length > 0 ? { markers } : {}),
    };
    sectionItems.get(segment.section)?.push(item);
    for (const claim of claims) {
      const categoryItems = sectionItems.get(claim.source.category);
      categoryItems?.push({
        id: claim.source.id,
        label: claim.source.label,
        path: claim.source.path,
        tokens: claim.tokens,
        position: `system #${segmentIndex + 1} (${segment.label})`,
      });
    }
  });

  const rawToolTokens = input.tools.map((tool) => Math.max(0, Math.floor(tool.tokens)));
  const toolTokens = fitPromptTokens(
    rawToolTokens,
    input.toolsBudget ?? rawToolTokens.reduce((sum, tokens) => sum + tokens, 0),
  );
  input.tools.forEach((tool, index) => {
    sectionItems.get('tools')?.push({
      id: `tool-${tool.name}`,
      label: tool.name,
      tokens: toolTokens[index],
    });
  });

  const sections: ContextPromptSourceSection[] = PROMPT_SECTION_LABELS.map(({ id, label }) => {
    const items = sectionItems.get(id) ?? [];
    return {
      id,
      label,
      tokens: items.reduce((sum, item) => sum + item.tokens, 0),
      items,
    };
  });

  const notices: string[] = [];
  if (unattributedCount > 0) {
    notices.push(
      `检测到构建后提示词被改写或来源位置变化，${unattributedCount} 个来源未能归因，已保留在系统提示主体中计费。`,
    );
  }
  return { sections, notices, complete: notices.length === 0 };
}

/**
 * 格式化提示词来源分类报告为多行文本
 *
 * 作为既有 /context 占用报告的追加段输出，不改变旧行结构。
 *
 * @param report 来源报告
 * @returns 多行文本
 */
export function formatContextPromptSourceReport(report: ContextPromptSourceReport): string {
  const lines = ['Prompt sources'];
  for (const section of report.sections) {
    lines.push(`  ${section.label}：${section.tokens} token`);
    if (section.items.length === 0) {
      lines.push('    - (none)');
      continue;
    }
    for (const item of section.items) {
      const position = item.position ? ` · ${item.position}` : '';
      const markers = item.markers?.length ? ` · ${item.markers.join(' ')}` : '';
      lines.push(`    - ${item.label}${position}：${item.tokens} token${markers}`);
    }
  }
  if (report.notices.length > 0) {
    lines.push('  Notes：');
    for (const notice of report.notices) {
      lines.push(`    - ${notice}`);
    }
  }
  return lines.join('\n');
}

/** 提示词来源解析入参 */
export interface PromptSourceParseInput {
  /** 始终注入的规则全文块（含 --- 文件头） */
  rulesSystemBlock?: string | null;
  /** 配置规则全文块（#### Rule 头） */
  configuredRuleBlocks?: readonly string[];
  /** 技能索引块（- slug: description） */
  skillsIndexBlock?: string | null;
  /** 落在动态段的附加注入文本（显式技能触发、路径匹配规则等） */
  dynamicSystemAppend?: string | null;
  /** 稳定段 id */
  segmentId: string;
  /** 动态段 id（缺省回退稳定段） */
  dynamicSegmentId?: string;
  /** 文本 token 估算函数 */
  countTokens: (text: string) => number;
}

/** 从规则全文块中拆出单个文件片段 */
function parseRuleFileSources(
  block: string,
  category: ContextPromptSourceCategory,
  segmentId: string,
  countTokens: (text: string) => number,
  idPrefix: string,
): ContextPromptSource[] {
  const marker = /^--- (.+?) ---$/gm;
  const markers: Array<{ start: number; label: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = marker.exec(block)) !== null) {
    markers.push({ start: match.index, label: match[1].trim() });
  }
  const sources: ContextPromptSource[] = [];
  markers.forEach((current, index) => {
    const end = markers[index + 1]?.start ?? block.length;
    const fragment = block.slice(current.start, end).trimEnd();
    if (!fragment || !current.label) {
      return;
    }
    sources.push({
      id: `${idPrefix}-${index + 1}`,
      category,
      label: current.label,
      path: current.label,
      segmentId,
      fragment,
      tokens: countTokens(fragment),
    });
  });
  return sources;
}

/** 从 #### Rule 头块中拆出单条配置规则 */
function parseConfiguredRuleSources(
  blocks: readonly string[],
  segmentId: string,
  countTokens: (text: string) => number,
  idPrefix: string,
): ContextPromptSource[] {
  const sources: ContextPromptSource[] = [];
  blocks.forEach((block, index) => {
    const firstLine = block.split('\n', 1)[0] ?? '';
    const sep = firstLine.lastIndexOf('：') >= 0 ? firstLine.lastIndexOf('：') : firstLine.lastIndexOf(':');
    const label = sep >= 0 ? firstLine.slice(sep + 1).trim() : firstLine.replace(/^#+\s*/, '').trim();
    if (!label || !block.trim()) {
      return;
    }
    sources.push({
      id: `${idPrefix}-${index + 1}`,
      category: 'instruction-files',
      label,
      segmentId,
      fragment: block.trimEnd(),
      tokens: countTokens(block.trimEnd()),
    });
  });
  return sources;
}

/** 从技能索引块中拆出单个技能条目 */
function parseSkillIndexSources(
  block: string,
  segmentId: string,
  countTokens: (text: string) => number,
  idPrefix: string,
): ContextPromptSource[] {
  const sources: ContextPromptSource[] = [];
  let index = 0;
  for (const line of block.split('\n')) {
    if (!line.startsWith('- ')) {
      continue;
    }
    const body = line.slice(2).trim();
    const colon = body.indexOf(':');
    const label = (colon >= 0 ? body.slice(0, colon) : body).trim();
    if (!label) {
      continue;
    }
    index += 1;
    sources.push({
      id: `${idPrefix}-${index}`,
      category: 'skills',
      label,
      segmentId,
      fragment: line,
      tokens: countTokens(line),
    });
  }
  return sources;
}

/** 从动态段中拆出显式技能触发块与路径匹配规则块 */
function parseDynamicSources(
  block: string,
  segmentId: string,
  countTokens: (text: string) => number,
  idPrefix: string,
): ContextPromptSource[] {
  const sources: ContextPromptSource[] = [];
  const blocks = block.split(/\n\n(?=#### )/);
  blocks.forEach((part, index) => {
    const firstLine = part.split('\n', 1)[0] ?? '';
    const fragment = part.trimEnd();
    if (!fragment) {
      return;
    }
    if (firstLine.startsWith('#### Skill:')) {
      const label = firstLine.slice('#### Skill:'.length).trim();
      if (label) {
        sources.push({
          id: `${idPrefix}-skill-${index + 1}`,
          category: 'skills',
          label,
          segmentId,
          fragment,
          tokens: countTokens(fragment),
        });
      }
      return;
    }
    if (firstLine.startsWith('#### Rule')) {
      const sep = firstLine.lastIndexOf('：') >= 0 ? firstLine.lastIndexOf('：') : firstLine.lastIndexOf(':');
      const label = sep >= 0 ? firstLine.slice(sep + 1).trim() : '';
      if (label) {
        sources.push({
          id: `${idPrefix}-rule-${index + 1}`,
          category: 'instruction-files',
          label,
          segmentId,
          fragment,
          tokens: countTokens(fragment),
        });
      }
    }
  });
  return sources;
}

/**
 * 从提示词装配产物中解析来源记录
 *
 * 只解析可精确定位的片段；解析不到的来源不产生记录，由报告侧保留在系统主体计费。
 *
 * @param input 规则/技能/动态注入块与段 id
 * @returns 来源记录（按类别内出现顺序）
 */
export function parsePromptSourceRecords(input: PromptSourceParseInput): ContextPromptSource[] {
  const sources: ContextPromptSource[] = [];
  const dynamicSegmentId = input.dynamicSegmentId ?? input.segmentId;
  if (input.rulesSystemBlock) {
    sources.push(
      ...parseRuleFileSources(
        input.rulesSystemBlock,
        'instruction-files',
        input.segmentId,
        input.countTokens,
        'instruction-file',
      ),
    );
  }
  if (input.configuredRuleBlocks?.length) {
    sources.push(
      ...parseConfiguredRuleSources(
        input.configuredRuleBlocks,
        input.segmentId,
        input.countTokens,
        'configured-rule',
      ),
    );
  }
  if (input.skillsIndexBlock) {
    sources.push(
      ...parseSkillIndexSources(
        input.skillsIndexBlock,
        input.segmentId,
        input.countTokens,
        'skill-index',
      ),
    );
  }
  if (input.dynamicSystemAppend) {
    sources.push(
      ...parseDynamicSources(
        input.dynamicSystemAppend,
        dynamicSegmentId,
        input.countTokens,
        'dynamic',
      ),
    );
  }
  return sources;
}

// ─── 逐轮上下文 / 缓存指标 ───

/** 逐轮 wire 用量（provider 报告原值，指标唯一数据源） */
export interface TurnWireUsage {
  /** 输入 token（含缓存） */
  inputTokens: number;
  /** 输出 token */
  outputTokens: number;
  /** 缓存读取 token */
  cacheReadTokens: number;
  /** 缓存写入 token */
  cacheWriteTokens: number;
}

/** 逐轮上下文指标入参 */
export interface TurnContextMetricsInput {
  /** wire 用量（provider 报告原值） */
  usage: TurnWireUsage;
  /** 本轮发送上下文占用（token） */
  contextUsedTokens: number;
  /** 上下文窗口（token） */
  contextWindowTokens: number;
  /** 压缩前上下文（发生压缩时） */
  preCompactTokens?: number;
  /** 压缩动作（缺省 none） */
  compactionLevel?: 'none' | 'budget' | 'summary' | 'fallback';
}

/** 逐轮上下文 / 缓存指标（仅数值与枚举，不含任何会话正文） */
export interface TurnContextMetrics {
  /** 缓存读取 token（wire 原值） */
  cacheReadTokens: number;
  /** 缓存写入 token（wire 原值） */
  cacheWriteTokens: number;
  /** 本轮发送上下文占用 */
  contextUsedTokens: number;
  /** 上下文窗口 */
  contextWindowTokens: number;
  /** 上下文占用占比（0~1；窗口未知时为 0） */
  contextUsageRatio: number;
  /** 压缩前上下文（未压缩时缺省） */
  preCompactTokens?: number;
  /** 压缩后上下文（未压缩时缺省） */
  postCompactTokens?: number;
  /** 压缩动作（未压缩时为 none） */
  compactionLevel: 'none' | 'budget' | 'summary' | 'fallback';
}

/** 压缩前占比的展示精度（四位小数，与展示百分比同精度） */
const RATIO_PRECISION = 10_000;

/** 取非负整数（非法值归零） */
function toNonNegativeInt(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.floor(value));
}

/** 计算占比（保留四位小数；分母非正时为 0） */
function toRatio(numerator: number, denominator: number): number {
  if (!(denominator > 0)) {
    return 0;
  }
  return Math.round((numerator / denominator) * RATIO_PRECISION) / RATIO_PRECISION;
}

/**
 * 构建逐轮上下文 / 缓存指标
 *
 * 口径：缓存读写直接取 wire 用量原值（不做二次换算），压缩前后仅在真正发生压缩时记录，
 * 未压缩轮次的 postCompactTokens 缺省，避免把「未压缩」误读成「压缩后等于压缩前」。
 *
 * @param input wire 用量与上下文占用
 * @returns 逐轮指标
 */
export function buildTurnContextMetrics(input: TurnContextMetricsInput): TurnContextMetrics {
  const contextUsedTokens = toNonNegativeInt(input.contextUsedTokens);
  const contextWindowTokens = toNonNegativeInt(input.contextWindowTokens);
  const compactionLevel = input.compactionLevel ?? 'none';
  const compacted = compactionLevel !== 'none';
  const preCompactTokens = compacted
    ? toNonNegativeInt(input.preCompactTokens ?? contextUsedTokens)
    : undefined;
  return {
    cacheReadTokens: toNonNegativeInt(input.usage.cacheReadTokens),
    cacheWriteTokens: toNonNegativeInt(input.usage.cacheWriteTokens),
    contextUsedTokens,
    contextWindowTokens,
    contextUsageRatio: toRatio(contextUsedTokens, contextWindowTokens),
    ...(compacted && preCompactTokens !== undefined ? { preCompactTokens } : {}),
    ...(compacted ? { postCompactTokens: contextUsedTokens } : {}),
    compactionLevel,
  };
}

/**
 * 校验逐轮指标与 wire 用量一致
 *
 * 缓存读写必须等于 provider 报告值；上下文占用不得超过窗口（窗口未知时跳过该检查）。
 *
 * @param metrics 逐轮指标
 * @param usage wire 用量
 * @returns 是否一致
 */
export function isTurnContextMetricsConsistent(
  metrics: TurnContextMetrics,
  usage: TurnWireUsage,
): boolean {
  if (metrics.cacheReadTokens !== toNonNegativeInt(usage.cacheReadTokens)) {
    return false;
  }
  if (metrics.cacheWriteTokens !== toNonNegativeInt(usage.cacheWriteTokens)) {
    return false;
  }
  if (metrics.contextWindowTokens > 0 && metrics.contextUsedTokens > metrics.contextWindowTokens) {
    return false;
  }
  return true;
}

/** 带时间戳的逐轮指标样本 */
export interface TurnContextMetricSample extends TurnContextMetrics {
  /** 记录时刻 */
  at: number;
}

/** 逐轮指标聚合 */
export interface TurnContextMetricsAggregate {
  /** 轮次数 */
  turns: number;
  /** 缓存读取合计 */
  cacheReadTokens: number;
  /** 缓存写入合计 */
  cacheWriteTokens: number;
  /** 平均上下文占用占比（无轮次时为 null） */
  averageContextUsageRatio: number | null;
  /** 最高上下文占用占比（无轮次时为 null） */
  peakContextUsageRatio: number | null;
  /** 发生压缩的轮次数 */
  compactedTurns: number;
  /** 平均压缩释放 token（无压缩轮次时为 null） */
  averageCompactionFreedTokens: number | null;
}

/**
 * 聚合逐轮指标（回读口径）
 *
 * @param samples 逐轮样本
 * @returns 聚合指标
 */
export function aggregateTurnContextMetrics(
  samples: readonly TurnContextMetricSample[],
): TurnContextMetricsAggregate {
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  let ratioSum = 0;
  let peakRatio = 0;
  let compactedTurns = 0;
  let freedSum = 0;
  for (const sample of samples) {
    cacheReadTokens += toNonNegativeInt(sample.cacheReadTokens);
    cacheWriteTokens += toNonNegativeInt(sample.cacheWriteTokens);
    ratioSum += sample.contextUsageRatio;
    peakRatio = Math.max(peakRatio, sample.contextUsageRatio);
    if (sample.compactionLevel !== 'none' && sample.preCompactTokens !== undefined) {
      compactedTurns += 1;
      freedSum += Math.max(0, sample.preCompactTokens - (sample.postCompactTokens ?? 0));
    }
  }
  const turns = samples.length;
  return {
    turns,
    cacheReadTokens,
    cacheWriteTokens,
    averageContextUsageRatio: turns > 0 ? Math.round((ratioSum / turns) * RATIO_PRECISION) / RATIO_PRECISION : null,
    peakContextUsageRatio: turns > 0 ? peakContextUsageRatioOrNull(peakRatio) : null,
    compactedTurns,
    averageCompactionFreedTokens:
      compactedTurns > 0 ? Math.round(freedSum / compactedTurns) : null,
  };
}

/** 最高占比包装（保持与平均占比同精度） */
function peakContextUsageRatioOrNull(value: number): number {
  return Math.round(value * RATIO_PRECISION) / RATIO_PRECISION;
}

/** 占比格式化（保留一位小数百分比） */
function formatRatioPercent(ratio: number | null): string {
  return ratio === null ? 'n/a' : `${(ratio * 100).toFixed(1)}%`;
}

/**
 * 格式化逐轮上下文指标聚合（/context 追加段）
 *
 * @param aggregate 逐轮指标聚合
 * @returns 多行文本
 */
export function formatTurnContextMetrics(
  aggregate: TurnContextMetricsAggregate,
): string {
  if (aggregate.turns === 0) {
    return 'Recent turn metrics: no recorded turns.';
  }
  const lines = [
    `Recent turn metrics: ${aggregate.turns} turns, cache read ${aggregate.cacheReadTokens}, cache write ${aggregate.cacheWriteTokens}`,
    `Context usage: avg ${formatRatioPercent(aggregate.averageContextUsageRatio)}, peak ${formatRatioPercent(aggregate.peakContextUsageRatio)}`,
  ];
  if (aggregate.compactedTurns > 0) {
    lines.push(
      `Compactions: ${aggregate.compactedTurns} turns, avg freed ${aggregate.averageCompactionFreedTokens ?? 0} tokens`,
    );
  }
  return lines.join('\n');
}
