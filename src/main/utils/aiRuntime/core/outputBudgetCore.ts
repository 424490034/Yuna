/**
 * outputBudgetCore — 输出预算窗口拟合。
 *
 * 部分 Chat Completions 风格 provider 会拒绝「prompt tokens + max_tokens 超过上下文窗口」
 * 的请求。若不拟合，大输出上限的模型在 prompt 越过「窗口 − 输出上限」后即报 400，
 * 远早于压缩触发。
 *
 * 拟合口径：max_tokens 压到「窗口 − prompt − 64 头寸」，下限 1024。
 * prompt 量取「最新可信 usage 锚 + 尾段本地计数」；无锚时全量本地计数。
 * 本地计数按 1/10 上浮（tokenizer 误差边距）。数组身份 memo 避免重复字符串化。
 * OpenRouter 类未给 cap 且非 alwaysSendMaxTokens 时不做拟合（省略 cap 由上游自限）。
 */

/** 拟合下限：低于此值的输出上限不再压缩 */
export const MIN_FITTED_OUTPUT_TOKENS = 1024;
/** 绝对头寸：无条件从剩余空间扣除，覆盖本地计数看不见的 framing token */
export const OUTPUT_FIT_HEADWAY_TOKENS = 64;
/** 本地计数上浮分母（1/10） */
const PROMPT_ESTIMATE_MARGIN_DIVISOR = 10;

/** 输出预算相关模型事实（供拟合决策的最小投影） */
export interface OutputBudgetModel {
  // info 模型默认输出上限
  maxTokens: number;
  // info 上下文窗口
  contextWindow: number;
  // info 宿主是否在窗口处停止生成而非拒绝请求（true 时不拟合）
  stopsOutputAtContextWindow?: boolean;
  // info OpenRouter 承载
  isOpenRouterHost?: boolean;
  // info 是否始终需要显式 cap
  alwaysSendMaxTokens?: boolean;
}

/** 提示词侧计数输入 */
export interface OutputBudgetPrompt {
  // info 系统提示词片段
  systemPrompt?: readonly string[];
  // info 活跃工具定义
  tools?: readonly unknown[];
  // info 仍声明但不活跃的工具定义
  inactiveTools?: readonly unknown[];
  // info 消息序列
  messages: readonly unknown[];
  // info 最新可信 usage 锚（provider 上报的 prompt tokens + 其后消息数索引）
  usageAnchor?: { index: number; tokens: number };
}

/** token 计数器（由调用方按模型分词器实现） */
export interface TokenCounter {
  // info 计数若干文本片段
  countTokens(fragments: readonly string[]): number;
  // info 计数消息序列
  countMessages(messages: readonly unknown[]): number;
  // info 计数单条消息
  countMessage(message: unknown): number;
}

// info framing（系统提示/工具定义）计数 memo：数组身份稳定则复用
const framingCounts = new WeakMap<
  readonly unknown[],
  { counter: TokenCounter; length: number; tokens: number }
>();

// info 本地计数上浮（tokenizer 误差边距）
function withMargin(localTokens: number): number {
  return localTokens + Math.ceil(localTokens / PROMPT_ESTIMATE_MARGIN_DIVISOR);
}

// info 工具定义片段（name/description/parameters JSON）
function toolFragments(tools: readonly unknown[]): string[] {
  const fragments: string[] = [];
  for (const tool of tools) {
    if (tool && typeof tool === 'object') {
      const record = tool as { name?: string; description?: string; parameters?: unknown };
      fragments.push(record.name ?? '', record.description ?? '', safeStringify(record.parameters));
    }
  }
  return fragments;
}

// info 安全 JSON 序列化（失败回退空串）
function safeStringify(value: unknown): string {
  if (value === undefined) return '';
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

// info framing 计数（带身份 memo）
function countFraming(
  items: readonly unknown[] | undefined,
  counter: TokenCounter,
  fragments: () => string[],
): number {
  if (!items || items.length === 0) return 0;
  const cached = framingCounts.get(items);
  if (cached && cached.counter === counter && cached.length === items.length) return cached.tokens;
  const tokens = counter.countTokens(fragments());
  framingCounts.set(items, { counter, length: items.length, tokens });
  return tokens;
}

// info 全量本地计数（系统提示 + 工具 + 消息）
function countContextTokens(prompt: OutputBudgetPrompt, counter: TokenCounter): number {
  return countFramingTokens(prompt, counter) + counter.countMessages(prompt.messages);
}

// info 仅计数请求前缀（系统提示 + 工具定义）
function countFramingTokens(prompt: OutputBudgetPrompt, counter: TokenCounter): number {
  return (
    countFraming(prompt.systemPrompt, counter, () => [...(prompt.systemPrompt ?? [])]) +
    countFraming(prompt.tools, counter, () => toolFragments(prompt.tools ?? [])) +
    countFraming(prompt.inactiveTools, counter, () => toolFragments(prompt.inactiveTools ?? []))
  );
}

/** prompt 量：锚点存在时取「锚 tokens + 尾段本地计数」，否则全量本地计数 */
export function countPromptTokens(prompt: OutputBudgetPrompt, counter: TokenCounter): number {
  const anchor = prompt.usageAnchor;
  if (!anchor) return withMargin(countContextTokens(prompt, counter));
  let tail = 0;
  for (let index = anchor.index + 1; index < prompt.messages.length; index++) {
    tail += counter.countMessage(prompt.messages[index]);
  }
  return anchor.tokens + withMargin(tail);
}

// info OpenRouter 承载且非始终需要 cap 时省略默认 cap
function omitsDefaultOutputCap(model: OutputBudgetModel): boolean {
  return model.isOpenRouterHost === true && model.alwaysSendMaxTokens !== true;
}

/**
 * 将输出上限拟合进上下文窗口。
 * 返回 undefined 表示不请求输出（保持省略）；返回原 maxTokens 表示无需压缩。
 */
export function fitOutputTokensToContextWindow(
  model: OutputBudgetModel,
  prompt: OutputBudgetPrompt,
  maxTokens: number | undefined,
  counter: TokenCounter,
): number | undefined {
  if (maxTokens === undefined && omitsDefaultOutputCap(model)) return undefined;
  const requested = maxTokens ?? model.maxTokens;
  const contextWindow = model.contextWindow;
  if (!requested || !contextWindow || contextWindow <= 0) return maxTokens;
  if (model.stopsOutputAtContextWindow === true) return maxTokens;

  const room = contextWindow - countPromptTokens(prompt, counter) - OUTPUT_FIT_HEADWAY_TOKENS;
  if (room >= requested) {
    // info 始终显式发送上限的宿主：未给定 maxTokens 时补上模型默认值，而非省略
    return maxTokens ?? (model.alwaysSendMaxTokens === true ? requested : undefined);
  }
  return Math.max(MIN_FITTED_OUTPUT_TOKENS, room);
}

/**
 * 上下文超窗预判：本地计数 prompt，一旦超出「窗口 − 头寸 − 最小输出」即返回该计数，
 * 否则返回 undefined。不做 tokenizer 误差上浮（调用方据此拒绝/强裁，只认明确超限）。
 * 计数在越过预算处停止，结果是下界（floor）。
 * @param contextWindow 模型上下文窗口
 * @param prompt 提示词计数输入
 * @param counter token 计数器
 * @returns 超窗时的 token 计数；未超窗或窗口未知返回 undefined
 */
export function countContextOverrun(
  contextWindow: number,
  prompt: OutputBudgetPrompt,
  counter: TokenCounter,
): number | undefined {
  if (!contextWindow || contextWindow <= 0) {
    return undefined;
  }
  const budget = contextWindow - OUTPUT_FIT_HEADWAY_TOKENS - MIN_FITTED_OUTPUT_TOKENS;
  let tokens = countFramingTokens(prompt, counter);
  for (const message of prompt.messages) {
    if (tokens > budget) {
      break;
    }
    tokens += counter.countMessage(message);
  }
  return tokens > budget ? tokens : undefined;
}
