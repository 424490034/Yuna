// info 知识库搜索与索引健康类型
/** 知识库搜索结果项 */
export interface KnowledgeSearchResultItem {
  chunkId: string;
  content: string;
  score: number;
  scoreKind: 'relevance' | 'ranking';
  rank: number;
  itemName: string;
  itemPath: string;
  knowledgeBaseName: string;
  baseId: number;
  itemId: string;
}

/** 索引健康问题项 */
export interface KnowledgeIndexItemIssue {
  itemId: string;
  itemName: string;
  reason: string;
  expectedChunks: number;
  actualChunks: number;
  missingVectors: number;
}

/** 索引健康检查结果 */
export interface KnowledgeIndexHealth {
  baseId: number;
  baseName: string;
  unitCount: number;
  chunkCount: number;
  orphanSearchTextCount: number;
  issues: KnowledgeIndexItemIssue[];
  healthy: boolean;
}

/** 索引修复结果 */
export interface KnowledgeIndexRepairResult {
  baseId: number;
  reindexedItemIds: string[];
  removedOrphanSearchText: number;
}

/** 索引健康检查响应 */
export interface KnowledgeHealthResponse {
  health: KnowledgeIndexHealth;
  repair?: KnowledgeIndexRepairResult;
}
