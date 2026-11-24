// info 知识库查询结果缓存：按 query + 索引版本失效，命中后跳过向量化与检索
import { createHash } from 'crypto';
import { BoundedLruCache } from './embeddingQueryCache';

// info 查询结果缓存条目上限，避免长会话缓存无限增长
const DEFAULT_QUERY_CACHE_ENTRIES = 128;

// info 缓存条目：查询文本与最终结果
export interface KnowledgeQueryCacheEntry {
  query: string;
  results: unknown[];
}

// info 查询缓存键输入
export interface KnowledgeQueryCacheKeyInput {
  query: string;
  topK: number;
  knowledgeBaseName?: string;
  // info 目标知识库的索引版本与配置签名，任一变化都会产生新键
  indexSignature: string;
}

// info 构造查询缓存键：哈希后定长存储，避免驻留长查询
export function makeKnowledgeQueryCacheKey(input: KnowledgeQueryCacheKeyInput): string {
  const payload = JSON.stringify([
    input.query,
    input.topK,
    input.knowledgeBaseName ?? '',
    input.indexSignature,
  ]);
  return createHash('sha256').update(payload, 'utf-8').digest('hex');
}

// info 全局有界查询结果缓存
export const knowledgeSearchQueryCache = new BoundedLruCache<KnowledgeQueryCacheEntry>(
  DEFAULT_QUERY_CACHE_ENTRIES,
);
