/**
 * semanticSearchCore — 工作区语义检索纯核心
 *
 * 口径：复用 TextChunker 的 token 预算切片，映射回原始行号；
 * 余弦相似度排序并过滤低分片段，不引入持久向量索引。
 */

import { chunkText } from '../../../../../ai/tools/repository/TextChunker';

/** 未评分的语义切片 */
export interface SemanticChunk {
  /** 工作区相对路径 */
  path: string;
  /** 1-based 起始行 */
  startLine: number;
  /** 1-based 结束行 */
  endLine: number;
  /** 切片文本 */
  text: string;
}

/** 带相似度分数的切片 */
export interface ScoredSemanticChunk extends SemanticChunk {
  /** 余弦相似度 */
  score: number;
}

/** 计算向量余弦相似度 */
export function cosineSimilarity(left: number[], right: number[]): number {
  const length = Math.min(left.length, right.length);
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < length; i += 1) {
    dot += left[i] * right[i];
    leftNorm += left[i] * left[i];
    rightNorm += right[i] * right[i];
  }
  if (leftNorm === 0 || rightNorm === 0) {
    return 0;
  }
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

/** 把文本切片并映射回原始行号 */
export function chunkFileContent(
  path: string,
  content: string,
  maxTokens = 1024,
  overlapTokens = 200,
): SemanticChunk[] {
  const chunks = chunkText(content, maxTokens, overlapTokens, 'delimiter', '\n');
  let cursor = 0;
  return chunks.map((chunk) => {
    const firstLine = chunk.content.split('\n').find((line) => line.trim()) ?? '';
    const index = firstLine ? content.indexOf(firstLine, cursor) : -1;
    const startLine = index >= 0 ? content.slice(0, index).split('\n').length : 1;
    const endLine = startLine + chunk.content.split('\n').length - 1;
    if (index >= 0) {
      cursor = index + firstLine.length;
    }
    return { path, startLine, endLine, text: chunk.content };
  });
}

/** 按余弦相似度排序并过滤低分 */
export function rankSemanticChunks(
  queryVector: number[],
  chunks: Array<SemanticChunk & { vector: number[] }>,
  options: { limit: number; minScore: number },
): ScoredSemanticChunk[] {
  return chunks
    .map((chunk) => ({
      path: chunk.path,
      startLine: chunk.startLine,
      endLine: chunk.endLine,
      text: chunk.text,
      score: cosineSimilarity(queryVector, chunk.vector),
    }))
    .filter((chunk) => chunk.score >= options.minScore)
    .sort((left, right) => right.score - left.score)
    .slice(0, options.limit);
}
