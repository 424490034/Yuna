/**
 * 本地 N-gram 模型核心：确定性分词、观察累积与反馈调整。
 */

import { enforceModelBounds } from './ngramBoundsCore';
import { bumpCount, bumpNested } from './ngramCounterCore';
import type { NgramBounds, NgramModel } from './ngramPredictTypes';

/** 确定性词元匹配模式 */
const TOKEN_PATTERN = /[\p{L}\p{N}_']+/gu;

/** 上下文键分隔符 */
const KEY_SEPARATOR = '\u0000';

/**
 * 将文本切成确定性小写词元。
 * @param text 原始文本
 * @returns 词元数组
 */
export function tokenize(text: string): string[] {
  return text.toLowerCase().match(TOKEN_PATTERN) ?? [];
}

/**
 * 归一化单个候选词。
 * @param token 原始词
 * @returns 小写去空白词
 */
export function normalizeToken(token: string): string {
  return token.trim().toLowerCase();
}

/**
 * 构造三元上下文键。
 * @param first 前一个词
 * @param second 当前词
 * @returns 上下文键
 */
export function trigramKey(first: string, second: string): string {
  return `${first}${KEY_SEPARATOR}${second}`;
}

/**
 * 观察一段真实文本并累积 n-gram 计数。
 * @param model 模型
 * @param text 文本
 * @param bounds 生效边界
 */
export function observeIntoModel(model: NgramModel, text: string, bounds: NgramBounds): void {
  /** 文本词元 */
  const tokens = tokenize(text);
  if (tokens.length === 0) {
    return;
  }
  for (let index = 0; index < tokens.length; index += 1) {
    /** 当前词 */
    const word = tokens[index];
    if (!word) {
      continue;
    }
    bumpCount(model.unigrams, word, 1);
    /** 前一个词 */
    const previous = index >= 1 ? tokens[index - 1] : undefined;
    /** 前两个词 */
    const first = index >= 2 ? tokens[index - 2] : undefined;
    if (previous) {
      bumpNested({ nested: model.bigrams, context: previous, word, delta: 1 });
    }
    if (first && previous) {
      bumpNested({ nested: model.trigrams, context: trigramKey(first, previous), word, delta: 1 });
    }
  }
  model.totalWords += tokens.length;
  model.history = [...model.history, ...tokens].slice(-bounds.maxHistoryWords);
  enforceModelBounds(model, bounds);
}

/**
 * 根据接受或拒绝调整上下文计数。
 * @param model 模型
 * @param before 光标前的完整文本
 * @param suggestion 建议的完整词
 * @param accepted 是否被接受
 * @param bounds 生效边界
 */
export function applyModelFeedback(
  model: NgramModel,
  before: string,
  suggestion: string,
  accepted: boolean,
  bounds: NgramBounds,
): void {
  /** 归一化建议词 */
  const word = normalizeToken(suggestion);
  if (word.length === 0 || !model.unigrams.has(word)) {
    return;
  }
  /** 上下文词元 */
  const beforeTokens = tokenize(before);
  /** 当前上下文词 */
  const last = beforeTokens[beforeTokens.length - 1];
  if (!last) {
    return;
  }
  /** 计数增量 */
  const delta = accepted ? 1 : -1;
  bumpNested({ nested: model.bigrams, context: last, word, delta });
  /** 前一个上下文词 */
  const first = beforeTokens[beforeTokens.length - 2];
  if (first) {
    bumpNested({ nested: model.trigrams, context: trigramKey(first, last), word, delta });
  }
  if (accepted) {
    bumpCount(model.unigrams, word, 1);
    model.totalWords += 1;
  }
  enforceModelBounds(model, bounds);
}
