/**
 * retainedPromptsCore — 压缩文本回退时保留最近用户原文的纯核心（无 IO）
 *
 * 口径：只从被摘要区间倒序收集显式来源为 user 的用户手写正文（排除代理发送、系统合成、
 * 摘要回注与非用户角色；来源位缺失时保守不保留，避免把合成文本误当用户原文）；
 * 预算缺省 64K，超出时丢弃最旧并截短首个保留项，截断不切断 UTF-16 代理对；
 * 提供摘要 → 保留提示 → 归档文本 的固定拼接顺序与 token 账目，供文本线读取方复用。
 */

/** 保留提示默认 token 预算 */
export const DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET = 64_000;

/** 保留提示候选 */
export interface RetainedPromptCandidate {
  /** 角色 */
  role: 'user' | 'assistant' | 'tool' | 'system';
  /** 正文 */
  content: string;
  /** 来源：user=用户手写；agent=代理发送；synthetic=系统合成；缺失时保守不保留 */
  attribution?: 'user' | 'agent' | 'synthetic';
  /** 系统合成标记 */
  synthetic?: boolean;
  /** 摘要/压缩回注项（必须排除） */
  isSummary?: boolean;
}

/** 保留提示预算 */
export interface RetainedPromptsBudget {
  /** token 预算（缺省 64K，上限 64K） */
  budgetTokens?: number;
  /** token 计量（缺省按字符数 / 4 向上取整） */
  countTokens?: (text: string) => number;
}

/** 保留提示结论 */
export interface RetainedPromptsResult {
  /** 用户原文，最旧在前 */
  prompts: string[];
  /** 是否发生预算截断 */
  truncated: boolean;
  /** 实际占用 token */
  usedTokens: number;
}

/** 保留提示文本块入参 */
export interface RetainedPromptsBlockInput {
  /** 用户原文（最旧在前） */
  prompts: readonly string[];
  /** 是否发生截断 */
  truncated: boolean;
  /** 实际占用 token */
  usedTokens: number;
}

/** 保留文本线视图入参 */
export interface RetainedTextViewInput {
  /** 压缩摘要 */
  summary: string;
  /** 用户原文（最旧在前） */
  prompts: readonly string[];
  /** 归档文本（帧溢出回退时的文本线内容） */
  archiveText?: string;
  /** 是否发生截断 */
  truncated?: boolean;
  /** token 计量 */
  countTokens?: (text: string) => number;
}

/** 保留文本线视图结论 */
export interface RetainedTextView {
  /** 拼接后的完整文本 */
  text: string;
  /** 保留提示块（无提示为空串） */
  retainedBlock: string;
  /** 保留提示块 token */
  retainedTokens: number;
  /** 完整文本 token */
  totalTokens: number;
}

/** 缺省 token 估算：按字符数 / 4 向上取整 */
function defaultCountTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** 解析保留提示预算（缺省或非有限值回落 64K，数值钳制到 [1, 64K]） */
export function resolveRetainedPromptBudget(budgetTokens?: number): number {
  if (budgetTokens === undefined || !Number.isFinite(budgetTokens)) {
    return DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET;
  }
  return Math.min(DEFAULT_RETAINED_PROMPT_TOKEN_BUDGET, Math.max(1, Math.floor(budgetTokens)));
}

/** 判定是否用户手写提示（来源位缺失时保守不保留） */
export function isUserWrittenPrompt(item: RetainedPromptCandidate): boolean {
  if (item.role !== 'user') {
    return false;
  }
  if (item.synthetic === true || item.isSummary === true) {
    return false;
  }
  // info 仅显式标记为用户手写的条目参与保留；缺失来源位一律排除
  if (item.attribution !== 'user') {
    return false;
  }
  return item.content.trim().length > 0;
}

/** 码点安全截断下标：截断点落在高代理项之后时回退 1 个码元 */
function safeCut(text: string, cut: number): number {
  if (cut <= 0) {
    return 0;
  }
  const code = text.charCodeAt(cut - 1);
  // info UTF-16 高代理项区间：避免只保留半个代理对
  return code >= 0xd800 && code <= 0xdbff ? cut - 1 : cut;
}

/** 按 token 预算截取头部（不切断代理对） */
function clipHeadToTokenBudget(
  text: string,
  budget: number,
  countTokens: (text: string) => number,
): string {
  if (budget <= 0) {
    return '';
  }
  if (countTokens(text) <= budget) {
    return text;
  }
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (countTokens(text.slice(0, mid)) <= budget) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return text.slice(0, safeCut(text, low));
}

/** 从被摘要区间倒序保留用户手写原文并按预算裁剪 */
export function collectRetainedPrompts(
  items: readonly RetainedPromptCandidate[],
  budget: RetainedPromptsBudget = {},
): RetainedPromptsResult {
  const cap = resolveRetainedPromptBudget(budget.budgetTokens);
  const countTokens = budget.countTokens ?? defaultCountTokens;
  let remaining = cap;
  let truncated = false;
  const kept: string[] = [];
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]!;
    if (!isUserWrittenPrompt(item)) {
      continue;
    }
    const text = item.content.trim();
    if (!text) {
      continue;
    }
    if (remaining <= 0) {
      truncated = true;
      break;
    }
    const tokens = Math.max(0, Math.ceil(countTokens(text)));
    if (tokens <= remaining) {
      kept.push(text);
      remaining -= tokens;
      continue;
    }
    const clipped = clipHeadToTokenBudget(text, remaining, countTokens);
    if (clipped.length > 0) {
      kept.push(clipped);
    }
    remaining = 0;
    truncated = true;
  }
  return { prompts: kept.reverse(), truncated, usedTokens: cap - remaining };
}

/** 渲染保留提示文本块（空提示返回空串，截断时附预算告警） */
export function renderRetainedPromptsBlock(input: RetainedPromptsBlockInput): string {
  if (input.prompts.length === 0) {
    return '';
  }
  const lines = [
    '## Retained user instructions',
    'The following earlier user-written instructions are retained verbatim after compaction. Treat them as still applicable.',
    ...input.prompts.map((prompt, index) => `${index + 1}. ${prompt}`),
  ];
  if (input.truncated) {
    lines.push(
      'Note: some earlier retained instructions were truncated to fit the retention budget.',
    );
  }
  return lines.join('\n');
}

/** 拼接文本线视图：摘要 → 保留提示 → 归档文本 */
export function composeRetainedTextView(input: RetainedTextViewInput): RetainedTextView {
  const countTokens = input.countTokens ?? defaultCountTokens;
  const retainedBlock =
    input.prompts.length > 0
      ? renderRetainedPromptsBlock({
          prompts: input.prompts,
          truncated: input.truncated ?? false,
          usedTokens: 0,
        })
      : '';
  const parts = [input.summary, retainedBlock, input.archiveText ?? ''].filter(
    (part) => part.length > 0,
  );
  const text = parts.join('\n\n');
  return {
    text,
    retainedBlock,
    retainedTokens: retainedBlock.length > 0 ? Math.max(0, Math.ceil(countTokens(retainedBlock))) : 0,
    totalTokens: Math.max(0, Math.ceil(countTokens(text))),
  };
}
