/**
 * summaryFoldCore — 摘要分窗折叠编排（纯核心，注入序列化/计量/摘要请求）
 *
 * 口径：
 * - 首次摘要从空 carried 起折叠，增量合并从调用方 prevSummary 起折叠；
 * - 每窗预算 = 输入总预算 − 实际携带摘要 token，上一窗真实产出作为下一窗输入；
 * - 溢出时按「已发送 token 的一半」缩小窗口重试同一批消息，低于最小窗口才上抛；
 * - 每窗前检查调用方取消信号，任一窗非溢出失败立即停止后续窗口。
 */

import { throwIfCompactionAborted } from './compactionAbortCore';
import {
  packSummaryWindow,
  resolveMinSummaryInputBudget,
  resolveOverflowInputBudget,
  resolveSummaryInputBudget,
  resolveSummaryOutputBudget,
} from './summaryWindowBudgetCore';

/** 单窗摘要请求 */
export interface SummaryFoldRequest {
  /** 本窗序列化文本（未 fit 时可能已被上层截断） */
  windowText: string;
  /** 本窗携带的上一窗摘要（首次为空） */
  carriedSummary: string;
  /** 本摘要请求输出预算 */
  maxOutputTokens: number;
  /** 窗口序号（从 0 开始） */
  windowIndex: number;
}

/** 单条超大窗口截断入参 */
export interface SummaryFoldOversizedInput {
  /** 超出预算的全文 */
  text: string;
  /** 本窗可用预算 */
  budgetTokens: number;
  /** 全文 token */
  tokens: number;
}

/** 摘要折叠入参 */
export interface SummaryFoldInput<T> {
  /** 全量消息（不被修改） */
  items: readonly T[];
  /** 摘要模型上下文窗口 */
  contextWindowTokens: number;
  /** 有效预留（推导默认输出预算） */
  reserveTokens: number;
  /** 显式 summaryMaxTokens */
  configuredSummaryMaxTokens?: number;
  /** 摘要模型输出硬上限 */
  modelMaxOutputTokens?: number;
  /** 序列化函数 */
  serialize: (items: readonly T[]) => string;
  /** token 计量函数 */
  countTokens: (text: string) => number;
  /** 单窗摘要请求 */
  summarize: (request: SummaryFoldRequest) => Promise<string>;
  /** 调用方初值（增量合并时传上一轮摘要） */
  initialSummary?: string;
  /** 调用方取消信号 */
  signal?: AbortSignal;
  /** 上下文溢出判定（缺省按常见错误文案） */
  isContextOverflow?: (error: unknown) => boolean;
  /** 单条超大窗口截断（缺省交给 provider 处理） */
  clampOversized?: (input: SummaryFoldOversizedInput) => string;
}

/** 摘要折叠结论 */
export interface SummaryFoldResult {
  /** 最终携带摘要 */
  summary: string;
  /** 实际折叠窗口数 */
  windowCount: number;
  /** 溢出重试次数 */
  overflowRetries: number;
}

/** 缺省上下文溢出判定：只认明确的超窗文案，避免误伤普通失败 */
function defaultIsContextOverflow(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /prompt is too long|context[_ -]?length|context window|too many tokens|exceeds? (?:the )?(?:maximum )?context/i.test(
    message,
  );
}

/**
 * 折叠摘要：按消息边界逐窗摘要，上一窗产出作为下一窗输入
 *
 * @param input 折叠入参
 * @returns 最终摘要与窗口统计
 */
export async function foldSummaryWindows<T>(
  input: SummaryFoldInput<T>,
): Promise<SummaryFoldResult> {
  const output = resolveSummaryOutputBudget({
    contextWindowTokens: input.contextWindowTokens,
    reserveTokens: input.reserveTokens,
    configuredSummaryMaxTokens: input.configuredSummaryMaxTokens,
    modelMaxOutputTokens: input.modelMaxOutputTokens,
  });
  const catalogBudget = resolveSummaryInputBudget(input.contextWindowTokens, output.maxTokens);
  const minInput = resolveMinSummaryInputBudget(input.contextWindowTokens);
  const isOverflow = input.isContextOverflow ?? defaultIsContextOverflow;
  let inputBudget = catalogBudget;
  let carried = input.initialSummary ?? '';
  let start = 0;
  let windowIndex = 0;
  let overflowRetries = 0;
  let itemTokens: readonly number[] | undefined;
  while (start < input.items.length) {
    throwIfCompactionAborted(input.signal);
    const carriedTokens = carried.length > 0 ? Math.max(0, Math.ceil(input.countTokens(carried))) : 0;
    const budgetTokens = Math.max(1, inputBudget - carriedTokens);
    const window = packSummaryWindow({
      items: input.items,
      start,
      budgetTokens,
      serialize: input.serialize,
      countTokens: input.countTokens,
      itemTokens,
      fastPath: start === 0 && carried.length === 0 && inputBudget === catalogBudget,
    });
    itemTokens = window.itemTokens;
    // info 窗口未推进说明边界异常，直接失败避免死循环
    if (window.end <= start) {
      throw new Error('摘要窗口未能推进');
    }
    const windowText = window.fits
      ? window.text
      : (input.clampOversized?.({ text: window.text, budgetTokens, tokens: window.tokens }) ??
        window.text);
    try {
      const summary = await input.summarize({
        windowText,
        carriedSummary: carried,
        maxOutputTokens: output.maxTokens,
        windowIndex,
      });
      carried = summary;
      start = window.end;
      windowIndex += 1;
    } catch (error) {
      if (!isOverflow(error)) {
        throw error;
      }
      const sent = Math.min(budgetTokens, window.tokens);
      if (sent <= minInput) {
        throw error;
      }
      inputBudget = resolveOverflowInputBudget({
        carriedTokens,
        sentTokens: sent,
        minInputTokens: minInput,
      });
      overflowRetries += 1;
      // info 同一 start 以更小窗口重切，继续循环
    }
  }
  return { summary: carried, windowCount: windowIndex, overflowRetries };
}
