// info 知识库搜索模式
export type KnowledgeSearchMode = 'hybrid' | 'vector' | 'keyword';

// info 知识库状态
export type KnowledgeStatus = 'completed' | 'failed';

// info 知识项类型
export type KnowledgeItemType = 'file' | 'directory';

// info 知识项处理状态
export type KnowledgeItemStatus =
  | 'idle'
  | 'reading'
  | 'embedding'
  | 'completed'
  | 'failed';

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

  // info RAG 嵌入配置
  embeddingModelId?: string; // 嵌入模型 ID
  dimensions?: number; // 向量维度

  // info RAG 检索配置
  rerankModelId?: string; // 重排序模型 ID
  threshold: number; // 相似度阈值，默认 0.5
  documentCount: number; // 返回文档数，默认 10
  searchMode: KnowledgeSearchMode; // 搜索模式，默认 'hybrid'
  hybridAlpha: number; // 混合搜索权重，默认 0.7（0=纯关键词，1=纯向量）

  // info 知识库状态
  status: KnowledgeStatus; // 状态
  error?: string; // 错误信息
}

// info 知识项模型（文件/目录级别）
export interface AIKnowledgeItem {
  id: string;
  baseId: number; // 关联知识库 ID
  type: KnowledgeItemType;
  path: string; // 相对路径
  name: string;
  status: KnowledgeItemStatus;
  error?: string;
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
