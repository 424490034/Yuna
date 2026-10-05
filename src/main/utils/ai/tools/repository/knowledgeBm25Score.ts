/**
 * FTS5 bm25 原始分归一化（纯函数，无 SQLite 依赖，便于单测）
 *
 * 背景：SQLite FTS5 的 `bm25()` 返回**负值**且数值越小越相关，
 * 而下游 `KnowledgeSearchService` 的 `keywordScore` 语义与之相反：
 * 分数越大越相关，且要与配置阈值（默认 0.5）直接比较。
 * 直接把 bm25 透传会导致「负分被阈值过滤」与「排序方向颠倒」两个问题。
 *
 * 归一策略：以当批最强命中（绝对值最大的 bm25）为锚，按比例映射到 (0, 1]。
 * - 保序：bm25 越负 → 绝对值越大 → 归一后分越高，排序语义不变
 * - 值域稳定在 (0, 1]，与 LIKE/BM25 回退路径同量纲，阈值语义可用
 * - top1 恒为 1，保证常规阈值下最强命中不被误杀
 */

/**
 * 将一批 bm25 原始分归一化为「越大越相关」的正分
 *
 * @param rawScores bm25 原始分（通常已按升序排列，最负者在前）；非有限值按 0 处理
 * @returns 与入参等长的正分数组，值域 (0, 1]；入参为空时返回空数组
 */
export function normalizeBm25Scores(rawScores: readonly number[]): number[] {
  if (rawScores.length === 0) {
    return [];
  }

  // info 非有限值与正数（bm25 理论上不会返回正数）统一取绝对值参与计算
  const magnitudes = rawScores.map((score) =>
    Number.isFinite(score) ? Math.abs(score) : 0,
  );

  // info 全批绝对值为 0（无区分度或全部为完美匹配）：无法按强弱排序，
  // info 此时统一给满分，避免产出 0 分导致整批被阈值过滤
  const maxMagnitude = magnitudes.reduce((max, value) => Math.max(max, value), 0);
  if (maxMagnitude <= 0) {
    return magnitudes.map(() => 1);
  }

  return magnitudes.map((value) => value / maxMagnitude);
}