// info 知识库索引 search_text 表中「搜索单元（分块）」的目标类型标识
// info 写入（rebuildMaterial）、删除（deleteByChunkIds / rebuildMaterial）与
// info 读取（FTS 检索、向量检索）三处必须使用同一取值，
// info 任一处不一致都会让检索静默查不到数据（无异常、直接返回空结果）
export const KNOWLEDGE_SEARCH_TEXT_UNIT_TARGET_TYPE = 'unit';
