// Qwen3-Embedding 向量的 L2 归一化
// transformers.js feature-extraction 仅提供 mean/cls/none 池化，
// Worker 请求 none（逐 token 嵌入），取最终 token 并做 L2 归一化。
// 此函数通过 .toString() 嵌入到 Worker 源码中。

export function l2normalize(vector: number[]): number[] {
  let sumSquares = 0
  for (const value of vector) sumSquares += value * value
  const norm = Math.sqrt(sumSquares)
  return norm === 0 ? vector : vector.map((value) => value / norm)
}