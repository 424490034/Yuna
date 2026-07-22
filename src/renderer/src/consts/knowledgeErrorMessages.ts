// info 知识库错误码 -> 中文用户提示映射表
export const KNOWLEDGE_ERROR_MESSAGES: Record<string, string> = {
  missing_embedding_model: '未配置嵌入模型，请先在设置中配置',
  missing_vector_store: '向量存储不可用',
  indexing_interrupted: '索引进程被中断，请重新索引',
  lock_acquisition_timeout: '操作超时，请稍后重试',
  idempotency_conflict: '此操作已被提交，请勿重复操作',
  item_not_found: '未找到指定知识项',
  base_not_found: '未找到指定知识库',
  file_not_found: '文件不存在或已被删除',
  embedding_failed: '向量嵌入生成失败',
  chunking_failed: '文本分块处理失败',
  unknown_error: '未知错误，请稍后重试',
};