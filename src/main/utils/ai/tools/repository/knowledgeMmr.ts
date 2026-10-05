/**
 * 知识库检索 MMR 多样性重排（纯函数，可直接单测）
 *
 * 背景：向量/FTS/RRF 均按相关性单维排序，topK 极易被同一文档的相邻分块占满，
 * 模型拿到的片段高度重复、覆盖面变窄。MMR（Maximal Marginal Relevance）在
 * 「与查询相关」与「与已选片段冗余低」之间取平衡，扩散命中面。
 *
 * 分数归一：RRF 分数（量级 1/(k+rank)）与余弦相似度量级差异极大，
 * 直接代入 λ 加权会被单一量级主导，故先按当批最大值归一到 [0,1]。
 */

/** MMR 重排入参项（content 用于去冗余相似度计算，score 为相关性） */
export interface MmrCandidate {
  content: string;
  score: number;
}

/** MMR 相关性权重：越大越偏相关，越小越偏多样 */
export const DEFAULT_MMR_LAMBDA = 0.7;

/** 分词：按非字母数字/汉字边界切分，统一小写 */
function tokenize(text: string): Set<string> {
  const normalized = text.toLowerCase();
  const tokens = new Set<string>();
  for (const token of normalized.split(/[^\p{L}\p{N}]+/u)) {
    if (token.length > 0) {
      tokens.add(token);
    }
  }
  return tokens;
}

/**
 * Jaccard 相似度（词集交并比）
 *
 * 相比余弦更廉价且对短文本分块更稳；两词集其一为空时按 0 处理（视为无冗余）。
 * @param textA 文本 A
 * @param textB 文本 B
 * @returns 0~1 相似度
 */
export function jaccardSimilarity(textA: string, textB: string): number {
  return jaccardOfTokenSets(tokenize(textA), tokenize(textB));
}

/**
 * 预分词后的 Jaccard 相似度（MMR 迭代内避免重复分词）
 * @param setA 文本 A 词集
 * @param setB 文本 B 词集
 * @returns 0~1 相似度
 */
function jaccardOfTokenSets(setA: ReadonlySet<string>, setB: ReadonlySet<string>): number {
  if (setA.size === 0 || setB.size === 0) {
    return 0;
  }
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) {
      intersection += 1;
    }
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

/**
 * MMR 重排
 *
 * 迭代 topK 次：每轮选出「λ 归一相关性 − (1−λ) 与已选最大相似度」最高的候选。
 * @param candidates 候选列表（不修改入参）
 * @param topK 选取数量
 * @param lambda 相关性权重 0~1
 * @returns 重排后（截断到 topK）的候选，保持原对象引用
 */
export function mmrRerank<T extends MmrCandidate>(
  candidates: readonly T[],
  topK: number,
  lambda: number = DEFAULT_MMR_LAMBDA,
): T[] {
  const limit = Math.trunc(topK);
  if (limit <= 0 || candidates.length === 0) {
    return [];
  }
  if (candidates.length <= 1) {
    return candidates.slice(0, limit);
  }
  // info λ 夹到 [0,1]：越界会让多样性项符号翻转，产出不可预期的排序
  const lambdaClamped = Math.min(1, Math.max(0, lambda));

  // info 相关性按当批最大值归一；全为0（无区分度）时统一给 1，退化为纯多样性排序
  const maxScore = candidates.reduce((acc, item) => Math.max(acc, item.score), 0);
  const normalizedRelevance = candidates.map((item) =>
    maxScore > 0 ? item.score / maxScore : 1,
  );

  const tokenSets = candidates.map((item) => tokenize(item.content));
  const picked: number[] = [];
  const remaining = new Set(candidates.map((_, index) => index));

  while (picked.length < limit && remaining.size > 0) {
    let bestIndex = -1;
    let bestValue = -Infinity;
    for (const index of remaining) {
      // info 与已选集合的最大相似度（未选过则天然为 0）
      let maxSimilarity = 0;
      for (const chosen of picked) {
        const similarity = jaccardOfTokenSets(tokenSets[index], tokenSets[chosen]);
        if (similarity > maxSimilarity) {
          maxSimilarity = similarity;
        }
      }
      const value =
        lambdaClamped * normalizedRelevance[index] - (1 - lambdaClamped) * maxSimilarity;
      if (value > bestValue) {
        bestValue = value;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) {
      break;
    }
    picked.push(bestIndex);
    remaining.delete(bestIndex);
  }

  return picked.map((index) => candidates[index]);
}