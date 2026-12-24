/**
 * 模型加载预设的表单状态类型。
 */
import type {
  LocalLlmBackendKind,
  LocalLlmCpuMoeMode,
  LocalLlmDraftGpu,
  LocalLlmDraftKind,
  LocalLlmDraftSampling,
  LocalLlmKvCacheType,
  LocalLlmLoraSelection,
  LocalLlmThinkingMode,
} from '../../../../../../../shared/localLlm/contracts';

export interface LoadPresetFormState {
  // 推理后端；未选择时由引擎决定
  backend?: LocalLlmBackendKind;
  // 上下文长度
  contextSize: number | null;
  // GPU 分层数
  gpuLayers: number | null;
  // 线程数
  threads: number | null;
  // 批次大小
  batchSize: number | null;
  // 微批次大小
  ubatchSize: number | null;
  // Flash Attention 开关
  flashAttention?: boolean;
  // 键值缓存量化类型
  kvCacheType?: LocalLlmKvCacheType;
  // 内存映射开关
  mmap?: boolean;
  // RoPE 频率基数
  ropeFrequencyBase: number | null;
  // RoPE 频率缩放系数
  ropeFrequencyScale: number | null;
  // 多卡张量切分比例的文本输入
  tensorSplit: string;
  // 并行槽位数
  parallel: number | null;
  // 随机种子
  seed: number | null;
  // 主显卡序号
  mainGpu: number | null;
  // 使用的专家数量
  numExpertsUsed: number | null;
  // 空闲卸载阈值（毫秒）
  idleTimeoutMs: number | null;
  // 首次请求就绪等待阈值（毫秒）
  readinessTimeoutMs: number | null;
  // 选中的 LoRA 适配器及可选的缩放系数
  lora: LocalLlmLoraSelection[];
  // K 缓存量化覆盖值
  kvCacheTypeK?: LocalLlmKvCacheType;
  // V 缓存量化覆盖值
  kvCacheTypeV?: LocalLlmKvCacheType;
  // 是否启用视觉投影器
  useMmproj?: boolean;
  // 是否把视觉投影器留在 CPU
  mmprojOnCpu?: boolean;
  // 是否启用草稿模型投机解码
  useDraft?: boolean;
  // 草稿模型算法
  draftKind?: LocalLlmDraftKind;
  // 每步最大草稿 token 数
  draftTokens?: number | null;
  // 最少草稿 token 数
  draftMinTokens?: number | null;
  // 草稿最低接受概率
  draftPMin?: number | null;
  // 草稿采样方式
  draftSampling?: LocalLlmDraftSampling;
  // 草稿模型放置位置
  draftGpu?: LocalLlmDraftGpu;
  // 草稿 K 缓存量化
  draftCacheTypeK?: LocalLlmKvCacheType;
  // 草稿 V 缓存量化
  draftCacheTypeV?: LocalLlmKvCacheType;
  // MoE 专家卸载模式
  cpuMoeMode?: LocalLlmCpuMoeMode;
  // 放在 CPU 的前 N 层专家
  cpuMoeLayers?: number | null;
  // 是否锁定内存
  mlock?: boolean;
  // 自定义聊天模板
  chatTemplate?: string;
  // 额外 llama-server 参数文本
  extraArgs?: string;
  // 思考模式
  thinking?: LocalLlmThinkingMode;
  // 思考强度
  reasoningEffort?: string;
  // 是否启用 n-gram 重复文本加速
  ngramSimple?: boolean;
}

// 后端下拉选项
export interface BackendOption {
  // 后端类型
  value: LocalLlmBackendKind;
  // 展示文案
  label: string;
}

