// info 知识库设置面板共享常量、展示映射与小工具
import type {
  ChunkStrategy,
  KnowledgeItemStatus,
  KnowledgeItemType,
  KnowledgeSearchMode,
  VectorModelProtocol,
  VectorModelPurpose,
} from '../../../apis/knowledgeTypes';

/** 搜索模式展示文案 */
export const SEARCH_MODE_LABEL: Record<KnowledgeSearchMode, string> = {
  hybrid: '混合搜索',
  vector: '向量搜索',
  keyword: '关键词搜索',
};

/** 分块策略展示文案 */
export const CHUNK_STRATEGY_LABEL: Record<ChunkStrategy, string> = {
  structured: '结构感知',
  delimiter: '分隔符分块',
};

/** 知识项状态展示配置 */
export const ITEM_STATUS_DISPLAY: Record<
  KnowledgeItemStatus,
  { label: string; className: string }
> = {
  idle: { label: '待处理', className: 'ref-kb-status--idle' },
  preparing: { label: '准备中', className: 'ref-kb-status--running' },
  processing: { label: '处理中', className: 'ref-kb-status--running' },
  reading: { label: '读取中', className: 'ref-kb-status--running' },
  embedding: { label: '嵌入中', className: 'ref-kb-status--running' },
  completed: { label: '已完成', className: 'ref-kb-status--ok' },
  failed: { label: '失败', className: 'ref-kb-status--error' },
  deleting: { label: '删除中', className: 'ref-kb-status--running' },
};

/** 知识项类型展示文案 */
export const ITEM_TYPE_LABEL: Record<KnowledgeItemType, string> = {
  file: '文件',
  directory: '目录',
  url: '网页',
  note: '笔记',
};

/** 文件解析引擎选项 */
export const FILE_PROCESSOR_OPTIONS = [
  { value: 'auto', label: '自动检测（根据扩展名选择）' },
  { value: 'pdf', label: 'PDF 解析引擎' },
  { value: 'docx', label: 'DOCX 解析引擎' },
  { value: 'xlsx', label: 'XLSX 解析引擎' },
  { value: 'csv', label: 'CSV 解析引擎' },
  { value: 'text', label: '文本解析引擎（TXT / MD）' },
  { value: 'html', label: 'HTML 解析引擎' },
  { value: 'json', label: 'JSON 解析引擎' },
];

/** 向量模型协议展示 */
export const VECTOR_PROTOCOL_DISPLAY: Record<
  VectorModelProtocol,
  { label: string; className: string }
> = {
  'openai-compatible': { label: 'OpenAI 兼容', className: 'ref-kb-tag--blue' },
  cohere: { label: 'Cohere', className: 'ref-kb-tag--purple' },
  custom: { label: '自定义', className: 'ref-kb-tag--orange' },
};

/** 向量模型用途展示 */
export const VECTOR_PURPOSE_DISPLAY: Record<
  VectorModelPurpose,
  { label: string; className: string }
> = {
  embedding: { label: 'Embedding', className: 'ref-kb-tag--cyan' },
  rerank: { label: 'Rerank', className: 'ref-kb-tag--purple' },
  both: { label: 'Embedding + Rerank', className: 'ref-kb-tag--green' },
};

/** 知识库表单取值 */
export interface KnowledgeFormValues {
  name: string;
  description?: string;
  rootPath: string;
  groupId?: string;
  chunkSize?: number;
  chunkOverlap?: number;
  chunkStrategy?: ChunkStrategy;
  chunkSeparator?: string;
  embeddingMode: 'keyword' | 'online' | 'local';
  embeddingModelId?: string;
  dimensions?: number;
  rerankModelId?: string;
  searchMode?: KnowledgeSearchMode;
  hybridAlpha?: number;
  threshold?: number;
  documentCount?: number;
  fileProcessorId?: string;
}

/** 默认表单值 */
export const DEFAULT_KNOWLEDGE_FORM: KnowledgeFormValues = {
  name: '',
  description: '',
  rootPath: '',
  chunkSize: 1024,
  chunkOverlap: 200,
  chunkStrategy: 'structured',
  embeddingMode: 'keyword',
  searchMode: 'hybrid',
  hybridAlpha: 0.7,
  threshold: 0.5,
  documentCount: 10,
  fileProcessorId: 'auto',
};

/** 格式化字节数 */
export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** 解析嵌入模式（依据模型 ID 前缀） */
export function resolveEmbeddingMode(modelId?: string): 'keyword' | 'online' | 'local' {
  if (!modelId) return 'keyword';
  return modelId.startsWith('local-embedding/') ? 'local' : 'online';
}

/** 解析拖拽文件绝对路径 */
export function resolveDroppedFilePath(file: File): string | null {
  try {
    const fromShell = window.yunaShell?.getPathForFile?.(file);
    if (typeof fromShell === 'string' && fromShell.length > 0) return fromShell;
  } catch {
    // info 继续尝试旧通道
  }
  try {
    const electron = window.electron as
      | { getPathForFile?: (target: File) => string }
      | undefined;
    const fromElectron = electron?.getPathForFile?.(file);
    if (typeof fromElectron === 'string' && fromElectron.length > 0) {
      return fromElectron;
    }
  } catch {
    // info 失败回退 File.path
  }
  const legacy = (file as File & { path?: string }).path;
  return typeof legacy === 'string' && legacy.length > 0 ? legacy : null;
}

/** 允许导入的知识库文件扩展名 */
export const KNOWLEDGE_ALLOWED_EXTENSIONS = [
  '.md',
  '.txt',
  '.pdf',
  '.docx',
  '.csv',
  '.xlsx',
];

/** 知识库单文件大小上限（50MB） */
export const KNOWLEDGE_MAX_FILE_SIZE = 50 * 1024 * 1024;
