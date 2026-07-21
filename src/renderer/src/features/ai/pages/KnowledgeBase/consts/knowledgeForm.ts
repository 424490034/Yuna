export enum KnowledgeOperateFormKeys {
  Name = 'name',
  Description = 'description',
  RootPath = 'rootPath',
  // info RAG 分块配置
  ChunkSize = 'chunkSize',
  ChunkOverlap = 'chunkOverlap',
  ChunkStrategy = 'chunkStrategy',
  ChunkSeparator = 'chunkSeparator',
  // info RAG 嵌入配置
  EmbeddingModelId = 'embeddingModelId',
  Dimensions = 'dimensions',
  // info RAG 检索配置
  RerankModelId = 'rerankModelId',
  Threshold = 'threshold',
  DocumentCount = 'documentCount',
  SearchMode = 'searchMode',
  HybridAlpha = 'hybridAlpha',
  // info 分组
  GroupId = 'groupId',
}

export const KnowledgeOperateFormDict = {
  [KnowledgeOperateFormKeys.Name]: '知识库名称',
  [KnowledgeOperateFormKeys.Description]: 'AI知识库介绍',
  [KnowledgeOperateFormKeys.RootPath]: '根目录',
  [KnowledgeOperateFormKeys.ChunkSize]: '分块大小',
  [KnowledgeOperateFormKeys.ChunkOverlap]: '分块重叠',
  [KnowledgeOperateFormKeys.ChunkStrategy]: '分块策略',
  [KnowledgeOperateFormKeys.ChunkSeparator]: '分隔符',
  [KnowledgeOperateFormKeys.EmbeddingModelId]: '嵌入模型',
  [KnowledgeOperateFormKeys.Dimensions]: '向量维度',
  [KnowledgeOperateFormKeys.RerankModelId]: '重排序模型',
  [KnowledgeOperateFormKeys.Threshold]: '相似度阈值',
  [KnowledgeOperateFormKeys.DocumentCount]: '检索文档数',
  [KnowledgeOperateFormKeys.SearchMode]: '搜索模式',
  [KnowledgeOperateFormKeys.HybridAlpha]: '混合权重',
  [KnowledgeOperateFormKeys.GroupId]: '所属分组',
};

export type KnowledgeOperateFormValues = {
  [KnowledgeOperateFormKeys.Name]: string;
  [KnowledgeOperateFormKeys.Description]?: string;
  [KnowledgeOperateFormKeys.RootPath]: string;
  [KnowledgeOperateFormKeys.ChunkSize]?: number;
  [KnowledgeOperateFormKeys.ChunkOverlap]?: number;
  [KnowledgeOperateFormKeys.ChunkStrategy]?: 'structured' | 'delimiter';
  [KnowledgeOperateFormKeys.ChunkSeparator]?: string;
  [KnowledgeOperateFormKeys.EmbeddingModelId]?: string;
  [KnowledgeOperateFormKeys.Dimensions]?: number;
  [KnowledgeOperateFormKeys.RerankModelId]?: string;
  [KnowledgeOperateFormKeys.Threshold]?: number;
  [KnowledgeOperateFormKeys.DocumentCount]?: number;
  [KnowledgeOperateFormKeys.SearchMode]?: 'hybrid' | 'vector' | 'keyword';
  [KnowledgeOperateFormKeys.HybridAlpha]?: number;
  [KnowledgeOperateFormKeys.GroupId]?: string;
};
