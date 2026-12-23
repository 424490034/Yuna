// info 知识库前端共享类型（nodeServer 知识库契约）

/** 知识库搜索模式 */
export type KnowledgeSearchMode = 'hybrid' | 'vector' | 'keyword';

/** 知识库状态 */
export type KnowledgeStatus = 'completed' | 'failed';

/** 知识项类型 */
export type KnowledgeItemType = 'file' | 'directory' | 'url' | 'note';

/** 知识项来源类型 */
export type KnowledgeItemSourceType = 'file' | 'directory' | 'url' | 'note';

/** 知识项处理状态 */
export type KnowledgeItemStatus =
  | 'idle'
  | 'preparing'
  | 'processing'
  | 'reading'
  | 'embedding'
  | 'completed'
  | 'failed'
  | 'deleting';

/** 分块策略 */
export type ChunkStrategy = 'structured' | 'delimiter';

/** 知识库主模型 */
export interface KnowledgeBaseModel {
  id: number;
  name: string;
  description?: string;
  rootPath: string;
  createTime: number;
  updateTime: number;
  chunkSize: number;
  chunkOverlap: number;
  chunkStrategy?: ChunkStrategy;
  chunkSeparator?: string;
  embeddingModelId?: string;
  dimensions?: number;
  rerankModelId?: string;
  threshold: number;
  documentCount: number;
  searchMode: KnowledgeSearchMode;
  hybridAlpha: number;
  fileProcessorId?: string;
  status: KnowledgeStatus;
  error?: string;
  groupId?: string;
}

/** 知识库列表请求 */
export interface KnowledgeListRequest {
  page: number;
  pageSize: number;
  name?: string;
  groupId?: string;
}

/** 知识库列表响应 */
export interface KnowledgeListResult {
  list: KnowledgeBaseModel[];
  total: number;
}

/** 知识库创建请求 */
export interface KnowledgeSaveRequest {
  name: string;
  description?: string;
  rootPath: string;
  chunkSize?: number;
  chunkOverlap?: number;
  chunkStrategy?: ChunkStrategy;
  chunkSeparator?: string;
  embeddingModelId?: string;
  dimensions?: number;
  rerankModelId?: string;
  threshold?: number;
  documentCount?: number;
  searchMode?: KnowledgeSearchMode;
  hybridAlpha?: number;
  status?: KnowledgeStatus;
  error?: string;
  groupId?: string;
  fileProcessorId?: string;
  id?: number;
}

/** 知识库编辑请求（局部更新） */
export type KnowledgeEditRequest = Partial<KnowledgeSaveRequest> & { id: number };

/** 知识库分组 */
export interface KnowledgeGroup {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

/** 知识项 */
export interface KnowledgeItem {
  id: string;
  baseId: number;
  type: KnowledgeItemType;
  path: string;
  name: string;
  status: KnowledgeItemStatus;
  error?: string;
  errorCode?: string;
  source?: KnowledgeItemSourceType;
  data?: string;
  chunkCount: number;
  createdAt: number;
  updatedAt: number;
}

/** 知识项列表请求 */
export interface KnowledgeItemListRequest {
  baseId: number;
  page?: number;
  pageSize?: number;
}

/** 知识项列表响应 */
export interface KnowledgeItemListResult {
  list: KnowledgeItem[];
  total: number;
  page: number;
  pageSize: number;
}

/** 知识块 */
export interface KnowledgeChunk {
  id: string;
  itemId: string;
  content: string;
  tokenCount: number;
  chunkIndex: number;
  metadata: string;
}

/** 知识块列表响应 */
export interface KnowledgeChunkListResult {
  chunks: KnowledgeChunk[];
  total: number;
  page: number;
  pageSize: number;
}

/** 知识项统计 */
export interface KnowledgeItemStats {
  total: number;
  idle: number;
  reading: number;
  embedding: number;
  completed: number;
  failed: number;
}

/** 知识项添加请求 */
export interface KnowledgeItemAddRequest {
  baseId: number;
  source: KnowledgeItemSourceType;
  name: string;
  url?: string;
  noteContent?: string;
}

/** 文件导入请求 */
export interface KnowledgeItemAddFileRequest {
  baseId: number;
  name: string;
  filePath: string;
}

/** 冲突检测项 */
export interface KnowledgeConflictItem {
  name: string;
  sourceType: KnowledgeItemSourceType;
  strategy: 'rename' | 'detect' | 'replace';
}

/** 冲突检测结果 */
export interface KnowledgeConflictDetectResult {
  conflicts: KnowledgeConflictItem[];
  resolved: Array<{
    originalName: string;
    resolvedName: string;
    action: 'rename' | 'replace' | 'skipped';
  }>;
}

/** 批量操作响应 */
export interface KnowledgeBatchResult {
  successCount: number;
  failedCount: number;
  failedIds: string[];
}

/** 任务进度 */
export interface KnowledgeJobProgress {
  jobId: string;
  type: string;
  baseId: number;
  itemId?: string;
  status: string;
  progress: number;
  message?: string;
  updatedAt: number;
}

export type {
  KnowledgeHealthResponse,
  KnowledgeIndexHealth,
  KnowledgeIndexItemIssue,
  KnowledgeIndexRepairResult,
  KnowledgeSearchResultItem,
} from './knowledgeSearchTypes';

export type {
  CreateVectorModelData,
  UpdateVectorModelData,
  VectorModelConfig,
  VectorModelProtocol,
  VectorModelPurpose,
  VectorModelTestRequest,
  VectorModelTestResult,
} from './knowledgeVectorTypes';
