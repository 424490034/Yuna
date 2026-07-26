// info 本地 Embedding 模型的输入限制常量
// info 用于本地 Embedding 推理流程,约束单次输入 token 数和分块重叠 token 数
// info 这些限制直接影响:
// info   - 单次推理的内存峰值(MAX_INPUT_TOKENS 越大,显存/内存占用越高)
// info   - 长文档分块的语义连续性(MAX_OVERLAP_TOKENS 越大,边界丢失越少但重复计算越多)

// info 单次输入最大 token 数
// info 超过此值的输入会被截断或分块处理
export const LOCAL_EMBEDDING_MAX_INPUT_TOKENS = 1024;

// info 相邻分块之间的重叠 token 数
// info 用于保证跨块边界的语义连续性,避免句子被硬切断
export const LOCAL_EMBEDDING_MAX_OVERLAP_TOKENS = 200;
