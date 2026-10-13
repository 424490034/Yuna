// info 知识库文件导入与目录扫描共用的文件类型约束
// info 扫描（就地引用）与文件导入（复制到 source 目录）共享同一份白名单与大小上限

// info 支持的扩展名白名单
export const KNOWLEDGE_SUPPORTED_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.pdf',
  '.docx',
  '.csv',
  '.xlsx',
]);

// info 单文件大小上限：50MB
export const KNOWLEDGE_MAX_FILE_SIZE = 50 * 1024 * 1024;
