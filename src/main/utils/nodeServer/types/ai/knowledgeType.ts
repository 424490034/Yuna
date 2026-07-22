// info 知识库搜索模式
export type KnowledgeSearchMode = 'hybrid' | 'vector' | 'keyword';

// info 知识库状态
export type KnowledgeStatus = 'completed' | 'failed';

// info 知识项类型
export type KnowledgeItemType = 'file' | 'directory' | 'url' | 'note';

// info 知识项来源类型
export type KnowledgeItemSourceType = 'file' | 'directory' | 'url' | 'note';

// info 知识项处理状态
export type KnowledgeItemStatus =
  | 'idle'
  | 'preparing'
  | 'processing'
  | 'reading'
  | 'embedding'
  | 'completed'
  | 'failed'
  | 'deleting';

// info 知识项错误码
export type KnowledgeItemErrorCode =
  | 'directory_not_migrated'
  | 'indexing_interrupted'
  | 'url_fetch_failed'
  | 'note_invalid';

// info 知识库错误码
export type KnowledgeBaseErrorCode =
  | 'missing_embedding_model'
  | 'missing_vector_store';

// info 分块策略
export type ChunkStrategy = 'structured' | 'delimiter';

// info 知识库统一错误码枚举
export enum KnowledgeErrorCode {
  MISSING_EMBEDDING_MODEL = 'missing_embedding_model',
  MISSING_VECTOR_STORE = 'missing_vector_store',
  INDEXING_INTERRUPTED = 'indexing_interrupted',
  LOCK_ACQUISITION_TIMEOUT = 'lock_acquisition_timeout',
  IDEMPOTENCY_CONFLICT = 'idempotency_conflict',
  ITEM_NOT_FOUND = 'item_not_found',
  BASE_NOT_FOUND = 'base_not_found',
  FILE_NOT_FOUND = 'file_not_found',
  EMBEDDING_FAILED = 'embedding_failed',
  CHUNKING_FAILED = 'chunking_failed',
  UNKNOWN_ERROR = 'unknown_error',
}

// info 知识库错误响应
export function knowledgeError(code: KnowledgeErrorCode, message: string) {
  return { success: false, error: { code, message } };
}

// info 搜索分数语义
export type KnowledgeSearchScoreKind = 'relevance' | 'ranking';

// info 搜索分数
export interface KnowledgeSearchScore {
  value: number;
  kind: KnowledgeSearchScoreKind;
}

// info 搜索增强结果
export interface KnowledgeSearchResult {
  chunkId: string;
  content: string;
  score: KnowledgeSearchScore;
  baseItemId: string;
  baseItemTitle: string;
}

// info 来源冲突策略
export type ConflictStrategy = 'rename' | 'detect' | 'replace';

// info 冲突检测结果
export interface ConflictItem {
  existingName: string;
  sourceType: KnowledgeItemSourceType;
  strategy: ConflictStrategy;
}

// info 知识库主模型
export interface AIKnowledgeModel {
  id: number;
  name: string; // 知识库名称
  description?: string; // 说明
  rootPath: string; // 知识库所在文件夹路径
  createTime: number;
  updateTime: number;

  // info RAG 分块配置
  chunkSize: number; // 分块大小，默认 1024
  chunkOverlap: number; // 分块重叠，默认 200
  chunkStrategy?: ChunkStrategy; // 分块策略，默认 structured
  chunkSeparator?: string; // 分块分隔符（delimiter 策略时使用）

  // info RAG 嵌入配置
  embeddingModelId?: string; // 嵌入模型 ID
  dimensions?: number; // 向量维度

  // info RAG 检索配置
  rerankModelId?: string; // 重排序模型 ID
  threshold: number; // 相似度阈值，默认 0.5
  documentCount: number; // 返回文档数，默认 10
  searchMode: KnowledgeSearchMode; // 搜索模式，默认 'hybrid'
  hybridAlpha: number; // 混合搜索权重，默认 0.7（0=纯关键词，1=纯向量）

  // info 文件处理器配置
  fileProcessorId?: string; // 文件解析引擎 ID，为空时使用自动检测

  // info 知识库状态
  status: KnowledgeStatus; // 状态
  error?: string; // 错误信息
  groupId?: string; // 分组 ID
}

// info 知识项模型（文件/目录/URL/笔记级别）
export interface AIKnowledgeItem {
  id: string;
  baseId: number; // 关联知识库 ID
  type: KnowledgeItemType;
  path: string; // 相对路径
  name: string;
  status: KnowledgeItemStatus;
  error?: string;
  errorCode?: KnowledgeItemErrorCode; // 错误码
  source?: KnowledgeItemSourceType; // 来源类型
  data?: string; // 来源元数据（JSON 字符串）
  chunkCount: number; // 分块数量
  createdAt: number;
  updatedAt: number;
}

// info 知识块模型
export interface AIKnowledgeChunk {
  id: string;
  itemId: string; // 关联知识项 ID
  content: string; // 文本内容
  tokenCount: number; // token 数量
  chunkIndex: number; // 分块索引
  metadata: string; // JSON 字符串：{ source, itemId, itemType, chunkIndex, tokenCount }
  vector?: Buffer; // 向量 BLOB
}
