/**
 * summaryWindowBudgetCore — 摘要分窗折叠的预算与装箱纯核心（无 IO、无 SDK 依赖）
 *
 * 口径：摘要有效预留 = max(15% 有效窗口, configuredReserve ?? 16384)（委托共享压缩预算核心）；
 * 输出预算未配置时取 reserve 的 0.8 且封顶 MAX_SUMMARY_TOKENS，显式配置受模型输出上限钳制
 * （公式唯一来源为 prompt/compactionSettings.resolveSummaryMaxTokens）。
 * 输入预算为窗口 0.8 减输出预算；溢出新预算 = 携带摘要 token + max(最小输入窗口, 已发送一半)。
 * 装箱按消息边界切窗；单窗快路径整段只计量一次；单条超大不丢条；分隔符膨胀回退到真正 fit 的结尾。
 */

import {
  computeEffectiveWindowTokens,
  computeReserveTokens,
} from '../../../../../shared/ai/ideContextWindow';
import {
  DEFAULT_RESERVE_TOKENS as COMPACTION_DEFAULT_RESERVE_TOKENS,
  MAX_SUMMARY_TOKENS as COMPACTION_MAX_SUMMARY_TOKENS,
  resolveSummaryMaxTokens,
} from '../../prompt/compactionSettings';

/** 摘要输入窗口缺失时的兜底窗口（token） */
export const DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS = 200_000;
/** 溢出重试的最小输入窗口上限（token） */
export const MIN_SUMMARY_INPUT_TOKENS = 16_384;
/** 摘要输出硬上限（token；与压缩设置同口径） */
export const MAX_SUMMARY_TOKENS = COMPACTION_MAX_SUMMARY_TOKENS;
/** 摘要输出预算缺省预留（与压缩设置同口径） */
export const DEFAULT_SUMMARY_RESERVE_TOKENS = COMPACTION_DEFAULT_RESERVE_TOKENS;

/** 摘要预算设置 */
export interface SummaryBudgetSettings {
  /** 摘要模型上下文窗口（非正数按默认窗口兜底） */
  contextWindowTokens: number;
  /** 有效预留（用于推导默认输出预算） */
  reserveTokens: number;
  /** 设置/调用显式 summaryMaxTokens（未设置传 undefined） */
  configuredSummaryMaxTokens?: number;
  /** 摘要模型输出硬上限 */
  modelMaxOutputTokens?: number;
}

/** 摘要输出预算结论 */
export interface SummaryOutputBudget {
  /** 本摘要请求输出 token 预算 */
  maxTokens: number;
  /** 预算来源：default=按 reserve 推导；configured=显式配置 */
  source: 'default' | 'configured';
}

/** 溢出重试预算入参 */
export interface OverflowInputBudgetInput {
  /** 已携带的摘要 token */
  carriedTokens: number;
  /** 本窗已发送 token */
  sentTokens: number;
  /** 最小输入窗口 */
  minInputTokens: number;
}

/** 分窗装箱入参 */
export interface PackSummaryWindowInput<T> {
  /** 全量消息（不被修改） */
  items: readonly T[];
  /** 本窗起点（已消费条数） */
  start: number;
  /** 本窗预算（已扣除携带摘要） */
  budgetTokens: number;
  /** 序列化函数（调用方注入，保持摘要渲染口径唯一） */
  serialize: (items: readonly T[]) => string;
  /** token 计量函数（摘要模型口径） */
  countTokens: (text: string) => number;
  /** 逐条 token 缓存（跨窗复用；长度须与 items 一致） */
  itemTokens?: readonly number[];
  /** 单窗快路径：首窗且预算充足时先整段序列化一次 */
  fastPath?: boolean;
}

/** 分窗装箱结论 */
export interface PackedSummaryWindow<T> {
  /** 本窗消息 */
  items: T[];
  /** 本窗起点 */
  start: number;
  /** 本窗终点（下一条未消费下标） */
  end: number;
  /** 本窗序列化文本 */
  text: string;
  /** 本窗 token */
  tokens: number;
  /** 是否在预算内 */
  fits: boolean;
  /** 回传更新后的逐条 token 缓存 */
  itemTokens: number[];
}

/** 正数有限数值守卫 */
function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** 摘要有效预留解析入参 */
export interface SummaryReserveInput {
  /** 摘要模型上下文窗口（非正数按默认窗口兜底） */
  contextWindowTokens: number;
  /** 摘要模型输出上限（参与有效窗口折算） */
  maxOutputTokens?: number;
  /** 显式预留 token（<=0 / 缺省按缺省预留 16384） */
  configuredReserveTokens?: number;
}

/**
 * 解析摘要有效预留：max(15% 有效窗口, configuredReserve ?? 16384)。
 *
 * 有效窗口 = 上下文窗口 − min(输出上限, 20k)，与压缩阈值同口径。
 *
 * @param input 窗口/输出/显式预留
 * @returns 有效预留 token
 */
export function resolveSummaryReserveTokens(input: SummaryReserveInput): number {
  const window =
    input.contextWindowTokens > 0
      ? input.contextWindowTokens
      : DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS;
  const effectiveWindow = computeEffectiveWindowTokens(window, input.maxOutputTokens);
  return computeReserveTokens(effectiveWindow, input.configuredReserveTokens);
}

/** 解析摘要输出预算：公式唯一来源为 compactionSettings.resolveSummaryMaxTokens */
export function resolveSummaryOutputBudget(settings: SummaryBudgetSettings): SummaryOutputBudget {
  const configured = isPositiveFinite(settings.configuredSummaryMaxTokens)
    ? settings.configuredSummaryMaxTokens
    : undefined;
  const modelMax = isPositiveFinite(settings.modelMaxOutputTokens)
    ? settings.modelMaxOutputTokens
    : undefined;
  const maxTokens = resolveSummaryMaxTokens({
    reserveTokens: settings.reserveTokens,
    ...(configured !== undefined ? { configured } : {}),
    ...(modelMax !== undefined ? { modelMaxTokens: modelMax } : {}),
  });
  return {
    maxTokens,
    source: configured !== undefined ? 'configured' : 'default',
  };
}

/** 解析摘要输入总预算（对话 + 携带摘要合计，下限 1） */
export function resolveSummaryInputBudget(
  contextWindowTokens: number,
  outputTokens: number,
): number {
  const window =
    contextWindowTokens > 0 ? contextWindowTokens : DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS;
  const output = outputTokens > 0 ? Math.floor(outputTokens) : 0;
  return Math.max(1, Math.floor(window * 0.8) - output);
}

/** 解析溢出重试的最小输入窗口（不超过 MIN_SUMMARY_INPUT_TOKENS） */
export function resolveMinSummaryInputBudget(contextWindowTokens: number): number {
  const window =
    contextWindowTokens > 0 ? contextWindowTokens : DEFAULT_SUMMARY_INPUT_WINDOW_TOKENS;
  return Math.min(MIN_SUMMARY_INPUT_TOKENS, Math.max(1_024, Math.floor(window / 8)));
}

/** 解析溢出后的新输入预算：携带摘要 + max(最小窗口, 已发送一半) */
export function resolveOverflowInputBudget(input: OverflowInputBudgetInput): number {
  const carried = Math.max(0, Math.floor(input.carriedTokens));
  const sent = Math.max(0, Math.floor(input.sentTokens));
  const minInput = Math.max(0, Math.floor(input.minInputTokens));
  return carried + Math.max(minInput, Math.floor(sent / 2));
}

/** 解析逐条 token 缓存（缺省或长度不符时逐条计算） */
function resolveItemTokens<T>(input: PackSummaryWindowInput<T>, total: number): number[] {
  const provided = input.itemTokens;
  if (provided && provided.length === total) {
    return provided.map((value) => Math.max(0, Math.floor(value)));
  }
  const tokens = new Array<number>(total);
  for (let index = 0; index < total; index += 1) {
    const text = input.serialize([input.items[index]!]);
    tokens[index] = Math.max(0, input.countTokens(text));
  }
  return tokens;
}

/** 规划下一个摘要窗口（按消息边界切分，单条超大不丢条） */
export function packSummaryWindow<T>(input: PackSummaryWindowInput<T>): PackedSummaryWindow<T> {
  const total = input.items.length;
  const start = Math.max(0, Math.min(Math.floor(input.start), total));
  const budget = Math.max(0, Math.floor(input.budgetTokens));
  // info 已消费完：返回空窗口
  if (start >= total) {
    return {
      items: [],
      start,
      end: start,
      text: '',
      tokens: 0,
      fits: true,
      itemTokens: input.itemTokens ? [...input.itemTokens] : [],
    };
  }
  // info 单窗快路径：整段只序列化并计量一次，fit 即返回
  if (input.fastPath === true && start === 0) {
    const fastText = input.serialize(input.items);
    const fastTokens = Math.max(0, input.countTokens(fastText));
    if (fastTokens <= budget) {
      return {
        items: [...input.items],
        start,
        end: total,
        text: fastText,
        tokens: fastTokens,
        fits: true,
        itemTokens: input.itemTokens ? [...input.itemTokens] : [],
      };
    }
  }
  const itemTokens = resolveItemTokens(input, total);
  // info 逐条累加候选结尾
  let end = start;
  let sum = 0;
  while (end < total) {
    const tokens = itemTokens[end]!;
    if (sum + tokens > budget) {
      break;
    }
    sum += tokens;
    end += 1;
  }
  // info 单条即超预算：不丢条，返回 not fits 交由上层截断
  if (end === start) {
    const single = input.items[start]!;
    const singleText = input.serialize([single]);
    return {
      items: [single],
      start,
      end: start + 1,
      text: singleText,
      tokens: Math.max(0, input.countTokens(singleText)),
      fits: false,
      itemTokens,
    };
  }
  let text = input.serialize(input.items.slice(start, end));
  let tokens = Math.max(0, input.countTokens(text));
  // info 分隔符膨胀：回退到真正 fit 的消息边界（至少保留一条）
  while (tokens > budget && end > start + 1) {
    end -= 1;
    text = input.serialize(input.items.slice(start, end));
    tokens = Math.max(0, input.countTokens(text));
  }
  return {
    items: input.items.slice(start, end),
    start,
    end,
    text,
    tokens,
    fits: tokens <= budget,
    itemTokens,
  };
}

/** 超大单条按 token 预算截断入参 */
export interface ClampSummaryTextInput {
  /** 原始文本 */
  text: string;
  /** 可用 token 预算 */
  budgetTokens: number;
  /** token 计量函数 */
  countTokens: (text: string) => number;
  /** 截断尾部提示（缺省省略号式说明） */
  marker?: string;
}

/** UTF-16 代理对高位区间（避免在代理对中间切断） */
function isHighSurrogate(codeUnit: number): boolean {
  return codeUnit >= 0xd800 && codeUnit <= 0xdbff;
}

/**
 * 超大单条文本按 token 预算截断（码点安全，附截断提示）
 *
 * 口径：文本不超预算时原样返回；超预算时二分最大可容纳前缀，
 * 优先保留截断提示；连提示都放不下时退化为纯前缀。
 *
 * @param input 截断入参
 * @returns 不超过预算的文本
 */
export function clampSummaryTextToTokenBudget(input: ClampSummaryTextInput): string {
  // info 非正预算直接返回空串
  const budget = Math.max(0, Math.floor(input.budgetTokens));
  if (budget <= 0 || input.text.length === 0) {
    return '';
  }
  // info 原文已在预算内无需截断
  if (input.countTokens(input.text) <= budget) {
    return input.text;
  }
  const marker = input.marker ?? '\n\n…（超长部分已省略）';
  // info 截断到码点安全位置（避免产生半个代理对）
  const safeSlice = (length: number): string => {
    if (length >= input.text.length) {
      return input.text;
    }
    const cut = Math.max(0, length);
    // info 若切点落在代理对高位之后，回退一位避免产生半个代理对
    return isHighSurrogate(input.text.charCodeAt(cut - 1))
      ? input.text.slice(0, cut - 1)
      : input.text.slice(0, cut);
  };
  // info 二分最大可容纳前缀（优先保留截断提示）
  let low = 0;
  let high = input.text.length;
  let best = '';
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = `${safeSlice(mid)}${marker}`;
    if (input.countTokens(candidate) <= budget) {
      best = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  if (best.length > 0) {
    return best;
  }
  // info 连截断提示都放不下：退化为纯前缀
  low = 0;
  high = input.text.length;
  let prefix = '';
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const candidate = safeSlice(mid);
    if (input.countTokens(candidate) <= budget) {
      prefix = candidate;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return prefix;
}
