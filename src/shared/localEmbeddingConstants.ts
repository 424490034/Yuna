// info 本地 Embedding 模型共享常量
// info 独立文件，位于 shared 目录，主进程与渲染端均从此文件导入
// info  src/shared/data/presets/localEmbedding.ts

/** Provider 唯一标识 */
export const LOCAL_EMBEDDING_PROVIDER_ID = 'local-embedding';

/** 显示名称 */
export const LOCAL_EMBEDDING_PROVIDER_NAME = 'Local Embedding';

/** 模型 ID（短名） */
export const LOCAL_EMBEDDING_MODEL_ID = 'qwen3-embedding-0.6b-onnx';

/** 模型显示名称 */
export const LOCAL_EMBEDDING_MODEL_NAME = 'Qwen3 Embedding 0.6B (Local)';

/** 向量维度 */
export const LOCAL_EMBEDDING_DIMENSIONS = 1024;

/** 模型分组 */
export const LOCAL_EMBEDDING_MODEL_GROUP = 'Qwen';

/** 完全限定模型 ID（providerKey/modelId） */
export const LOCAL_EMBEDDING_UNIQUE_MODEL_ID =
  'local-embedding/qwen3-embedding-0.6b-onnx';
