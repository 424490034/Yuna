// info 知识库网关辅助：请求归一化、结果合并与对外摘要（纯函数，便于单测）

// info 默认返回条数
const DEFAULT_TOP_K = 5

// info 单次检索最大条数（与知识库 Agent 工具上限一致）
const MAX_TOP_K = 20

// info 归一化后的检索请求
export interface KnowledgeSearchRequest {
  query: string
  knowledgeBaseId?: number
  topK: number
}

// info 对外知识库摘要（不暴露根路径等本机细节之外的字段）
export interface KnowledgeBaseSummary {
  id: number
  name: string
  description?: string
  rootPath: string
  status: string
  searchMode: string
  documentCount: number
}

// info 知识库模型的最小读取形状（避免在纯函数层依赖数据库类型）
export interface KnowledgeBaseLike {
  id: number
  name: string
  description?: string
  rootPath: string
  status: string
  searchMode: string
  documentCount: number
}

// info 命中项最小形状（按 score 排序）
export interface ScoredResult {
  score: number
}

/** 知识库模型转为对外摘要 */
export function toKnowledgeBaseSummary(model: KnowledgeBaseLike): KnowledgeBaseSummary {
  return {
    id: model.id,
    name: model.name,
    description: model.description,
    rootPath: model.rootPath,
    status: model.status,
    searchMode: model.searchMode,
    documentCount: model.documentCount,
  }
}

/**
 * 归一化检索请求体：
 * - query 必须为非空字符串
 * - knowledgeBaseId 可选，存在时必须为正整数
 * - topK 缺省 5，超出 1..20 时夹紧
 */
export function normalizeKnowledgeSearchRequest(
  body: unknown,
): KnowledgeSearchRequest | { error: string } {
  if (!body || typeof body !== 'object') {
    return { error: 'Invalid request body' }
  }
  const candidate = body as {
    query?: unknown
    knowledgeBaseId?: unknown
    topK?: unknown
  }
  if (typeof candidate.query !== 'string' || !candidate.query.trim()) {
    return { error: 'query is required' }
  }
  if (candidate.knowledgeBaseId !== undefined) {
    const id = Number(candidate.knowledgeBaseId)
    if (!Number.isInteger(id) || id <= 0) {
      return { error: 'knowledgeBaseId must be a positive integer' }
    }
  }
  const rawTopK = candidate.topK === undefined ? DEFAULT_TOP_K : Number(candidate.topK)
  if (!Number.isFinite(rawTopK)) {
    return { error: 'topK must be a number' }
  }
  const topK = Math.min(Math.max(Math.trunc(rawTopK), 1), MAX_TOP_K)
  return {
    query: candidate.query.trim(),
    ...(candidate.knowledgeBaseId === undefined
      ? {}
      : { knowledgeBaseId: Number(candidate.knowledgeBaseId) }),
    topK,
  }
}

/** 跨知识库结果按得分降序合并并截断到 topK */
export function mergeSearchResults<T extends ScoredResult>(items: T[], topK: number): T[] {
  return [...items].sort((a, b) => b.score - a.score).slice(0, topK)
}
