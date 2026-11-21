/**
 * 本地 N-gram 补全核心：按一元/二元/三元插值打分并应用最小置信度阈值。
 */

import { contextTotal } from './ngramCounterCore';
import { normalizeToken, tokenize, trigramKey } from './ngramModelCore';
import type { NgramCompletion, NgramModel } from './ngramPredictTypes';

/**
 * 根据上下文与前缀给出补全。
 * @param model 模型
 * @param before 光标前的完整文本
 * @param prefix 当前已输入前缀
 * @param minConfidence 最小置信度
 * @returns 补全结果（低于阈值或无所匹配时为 null）
 */
export function completeFromModel(
  model: NgramModel,
  before: string,
  prefix: string,
  minConfidence: number,
): NgramCompletion | null {
  /** 归一化前缀 */
  const normalizedPrefix = normalizeToken(prefix);
  /** 上下文词元 */
  const beforeTokens = tokenize(before);
  /** 生效上下文 */
  const context = beforeTokens.length > 0 ? beforeTokens.slice(-2) : model.history.slice(-2);
  /** 当前上下文词 */
  const last = context[context.length - 1];
  /** 前一个上下文词 */
  const first = context[context.length - 2];
  /** 三元候选表 */
  const trigramFollowers = first && last ? model.trigrams.get(trigramKey(first, last)) : undefined;
  /** 二元候选表 */
  const bigramFollowers = last ? model.bigrams.get(last) : undefined;
  /** 三元总次数 */
  const trigramTotal = contextTotal(trigramFollowers);
  /** 二元总次数 */
  const bigramTotal = contextTotal(bigramFollowers);
  /** 一元总次数 */
  const unigramTotal = Math.max(1, model.totalWords);
  /** 最佳候选 */
  let best: { word: string; confidence: number; count: number } | null = null;
  for (const [word, count] of model.unigrams) {
    // info 仅考虑能形成非空后缀的前缀匹配
    if (word.length <= normalizedPrefix.length || !word.startsWith(normalizedPrefix)) {
      continue;
    }
    /** 一元概率 */
    const unigramProbability = count / unigramTotal;
    /** 二元概率 */
    const bigramProbability =
      bigramFollowers && bigramTotal > 0 ? (bigramFollowers.get(word) ?? 0) / bigramTotal : 0;
    /** 三元概率 */
    const trigramProbability =
      trigramFollowers && trigramTotal > 0 ? (trigramFollowers.get(word) ?? 0) / trigramTotal : 0;
    /** 候选得分 */
    let score = unigramProbability;
    if (trigramFollowers && trigramTotal > 0) {
      score = 0.6 * trigramProbability + 0.3 * bigramProbability + 0.1 * unigramProbability;
    } else if (bigramFollowers && bigramTotal > 0) {
      score = 0.7 * bigramProbability + 0.3 * unigramProbability;
    }
    // info 同分时按词频与词序保证确定性
    const better =
      !best ||
      score > best.confidence ||
      (score === best.confidence && count > best.count) ||
      (score === best.confidence && count === best.count && word < best.word);
    if (better) {
      best = { word, confidence: score, count };
    }
  }
  if (!best || best.confidence < minConfidence) {
    return null;
  }
  return { word: best.word, suffix: best.word.slice(normalizedPrefix.length), confidence: best.confidence };
}
