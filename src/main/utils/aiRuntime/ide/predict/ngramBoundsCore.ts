/**
 * 本地 N-gram 边界核心：按词表、上下文条目与历史长度裁剪模型。
 */

import { bumpNested, countPairs } from './ngramCounterCore';
import type { NgramBounds, NgramModel } from './ngramPredictTypes';

/** 上下文键分隔符 */
const KEY_SEPARATOR = '\u0000';

/**
 * 将嵌套表裁剪到指定条目上限。
 * @param nested 嵌套计数表
 * @param limit 条目上限
 */
function boundNested(nested: Map<string, Map<string, number>>, limit: number): void {
  if (countPairs(nested) <= limit) {
    return;
  }
  /** 扁平条目 */
  const entries: { context: string; word: string; count: number }[] = [];
  for (const [context, followers] of nested) {
    for (const [word, count] of followers) {
      entries.push({ context, word, count });
    }
  }
  // info 保留高计数条目，同分时按键排序保证确定性
  entries.sort((left, right) => {
    if (right.count !== left.count) {
      return right.count - left.count;
    }
    /** 左侧键 */
    const leftKey = `${left.context}${KEY_SEPARATOR}${left.word}`;
    /** 右侧键 */
    const rightKey = `${right.context}${KEY_SEPARATOR}${right.word}`;
    return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
  });
  nested.clear();
  for (const entry of entries.slice(0, limit)) {
    bumpNested({ nested, context: entry.context, word: entry.word, delta: entry.count });
  }
}

/**
 * 移除目标词已不在词表中的 n-gram 条目。
 * @param model 模型
 * @param nested 嵌套计数表
 */
function pruneNestedVocabulary(model: NgramModel, nested: Map<string, Map<string, number>>): void {
  for (const [context, followers] of nested) {
    for (const word of [...followers.keys()]) {
      if (!model.unigrams.has(word)) {
        followers.delete(word);
      }
    }
    if (followers.size === 0) {
      nested.delete(context);
    }
  }
}

/**
 * 执行词表、上下文与历史边界裁剪。
 * @param model 模型
 * @param bounds 生效边界
 */
export function enforceModelBounds(model: NgramModel, bounds: NgramBounds): void {
  if (model.unigrams.size > bounds.maxVocabulary) {
    /** 按计数与词序排序的条目 */
    const entries = [...model.unigrams.entries()].sort((left, right) => {
      if (right[1] !== left[1]) {
        return right[1] - left[1];
      }
      return left[0] < right[0] ? -1 : left[0] > right[0] ? 1 : 0;
    });
    model.unigrams.clear();
    for (const [word, count] of entries.slice(0, bounds.maxVocabulary)) {
      model.unigrams.set(word, count);
    }
    pruneNestedVocabulary(model, model.bigrams);
    pruneNestedVocabulary(model, model.trigrams);
  }
  boundNested(model.bigrams, bounds.maxContexts);
  boundNested(model.trigrams, bounds.maxContexts);
  if (model.history.length > bounds.maxHistoryWords) {
    model.history = model.history.slice(-bounds.maxHistoryWords);
  }
}
