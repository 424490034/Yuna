/**
 * 常见本地模型术语解释词典：供参数旁的「?」提示与词典列表使用。
 */
export interface TermEntry {
  id: string;
  term: string;
  short: string;
  detail: string;
}

// 词条清单
export const TERM_ENTRIES: TermEntry[] = [
  { id: 'gguf', term: 'GGUF', short: '本地大模型常用的单文件权重格式。', detail: '把模型权重、tokenizer 与元数据打包在一个文件里，llama.cpp 引擎直接读取即可运行，无需额外转换。' },
  { id: 'quant', term: '量化（如 Q4_K_M）', short: '把权重用更少位数存储，换取更小的体积与显存占用。', detail: 'Q4 表示约 4 bit 精度，Q8 约 8 bit。位数越低越省显存、跑得越快，但画质/智力会有轻微损失；Q4_K_M 通常是体积与效果平衡最好的选择。' },
  { id: 'context', term: '上下文长度（Context）', short: '模型一次能看到的对话与文本总量（token 数）。', detail: '包括历史对话、输入提示和模型刚生成的回复。开太大线性增加 KV 缓存显存占用，4096–8192 对日常问答已够用。' },
  { id: 'kv-cache', term: 'KV 缓存与量化（KV Cache）', short: '缓存已生成 token 的中间计算结果，避免重复计算。', detail: '上下文越长 KV 缓存占显存越多；把 KV 类型从 f16 调成 q8_0 能省一半缓存显存，精度影响很小。' },
  { id: 'gpu-layers', term: 'GPU 分层（GPU Layers）', short: '把多少层模型权重放到显卡上跑，其余留给 CPU。', detail: '设为最大（如 99/999）表示尽量全放显卡，速度最快；显存不够时可减少层数，超出部分自动由内存与 CPU 承担。' },
  { id: 'vram-estimate', term: '显存估算', short: '根据权重大小、上下文与缓存类型估算运行所需显存。', detail: '实际占用还受批次大小、并行槽位与 CUDA 运行时影响；本工具也会在真实加载后记录实测显存来校准估算。' },
  { id: 'imatrix', term: 'imatrix（重要性矩阵）', short: '记录哪些权重对输出更关键的校准数据，用于更准地量化。', detail: '用一段有代表性的文本跑一遍模型统计激活重要度；带 imatrix 量化出的低比特模型通常比盲目量化更聪明。' },
  { id: 'flash-attention', term: 'Flash Attention', short: '更省显存、更快的注意力计算实现。', detail: '显卡与驱动支持时建议开启：减少显存读写开销，长上下文下收益更明显。' },
  { id: 'lora', term: 'LoRA 适配器', short: '叠加在主模型上的小型增量权重，用于定制风格或领域能力。', detail: '本身不是完整模型，必须挂在兼容的主权重上一起加载；也能转换成独立的 GGUF。' },
  { id: 'draft-mtp', term: '草稿模型 / 投机解码（Draft / MTP）', short: '用小草稿模型先猜几个 token，大模型一次性核对提速。', detail: '主模型负责最终把关，回答质量不变；草稿被接受的比例越高，整体生成速度越快。' },
  { id: 'mmproj', term: '视觉投影器（mmproj）', short: '让文字模型能看懂图片的多模态适配文件。', detail: '与视觉模型权重配套使用：有 mmproj 文件才能上传图片提问。' },
  { id: 'profile', term: '启动参数档位（Profile）', short: '为一个模型保存多套命名好的加载参数。', detail: '比如「极速纯 GPU（4K 上下文）」与「长文档（16K 上下文）」各存一套，用的时候一键切换，不用每次手调。' },
  { id: 'openai-api', term: 'OpenAI 兼容接口', short: '对外提供 /v1/chat/completions 等标准 REST 接口。', detail: '让其他支持自定义 Base URL 的聊天客户端、代码插件直接调用你本机跑的模型，默认地址为本机回环地址。' },
  { id: 'anthropic-api', term: 'Anthropic Messages 接口', short: '对外提供 /v1/messages 标准接口，供 Claude Code 等工具接入。', detail: '与 OpenAI 格式的区别是请求体字段与流式事件不同，本工具已做双向格式适配。' },
];

// 按 id 查词条
export function findTermEntry(id: string): TermEntry | undefined {
  return TERM_ENTRIES.find((item) => item.id === id);
}
