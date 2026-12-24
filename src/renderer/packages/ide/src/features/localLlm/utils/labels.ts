/**
 * 本地 LLM 管理页的展示文案映射。
 *
 * 这里只包含状态与能力的中性标签，不拼接任何底层故障文本。
 */
import type {
  LocalLlmActivityKind,
  LocalLlmBackendKind,
  LocalLlmInstanceState,
  LocalLlmLoadPhase,
  LocalLlmModelCapabilities,
} from '../../../../../../../shared/localLlm/contracts';
import type { ModelStatusKey } from './modelLibrary';

// 状态徽标可用的语气
export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

// 实例状态文案
export const INSTANCE_STATE_LABELS: Record<LocalLlmInstanceState, string> = {
  unloaded: '未加载',
  queued: '排队中',
  loading: '加载中',
  ready: '已就绪',
  busy: '推理中',
  idle: '空闲',
  unloading: '卸载中',
  faulted: '异常',
};

// 实例状态对应的徽标语气
export const INSTANCE_STATE_TONES: Record<LocalLlmInstanceState, BadgeTone> = {
  unloaded: 'neutral',
  queued: 'warning',
  loading: 'accent',
  ready: 'success',
  busy: 'accent',
  idle: 'success',
  unloading: 'warning',
  faulted: 'danger',
};

// 模型库行状态文案
export const MODEL_STATUS_LABELS: Record<ModelStatusKey, string> = {
  ready: '已就绪',
  loading: '加载中',
  idle: '未加载',
  unavailable: '不可加载',
};

// 模型库行状态语气
export const MODEL_STATUS_TONES: Record<ModelStatusKey, BadgeTone> = {
  ready: 'success',
  loading: 'accent',
  idle: 'neutral',
  unavailable: 'danger',
};

// 派生操作文案
export const ACTIVITY_LABELS: Record<LocalLlmActivityKind, string> = {
  validating: '正在检查模块',
  starting: '正在启动引擎',
  scanning: '正在扫描模型',
  loading: '正在加载模型',
  unloading: '正在卸载模型',
  downloading: '正在下载模型',
};

// 加载阶段文案
export const LOAD_PHASE_LABELS: Record<LocalLlmLoadPhase, string> = {
  queued: '排队中',
  preparing: '准备中',
  loading_weights: '加载权重中',
  warming_up: '预热中',
};

// 推理后端文案
export const BACKEND_LABELS: Record<LocalLlmBackendKind, string> = {
  cpu: 'CPU',
  cuda: 'CUDA',
  rocm: 'ROCm',
  vulkan: 'Vulkan',
  metal: 'Metal',
};

// 模型能力文案
export const CAPABILITY_LABELS: Record<keyof LocalLlmModelCapabilities, string> = {
  text: '文本',
  vision: '视觉',
  toolCalling: '工具调用',
  streaming: '流式',
  reasoning: '推理',
  speculativeDecoding: '投机解码',
  lora: 'LoRA',
};

// 提取模型当前开启的能力标签
export function getSupportedCapabilityLabels(
  capabilities: LocalLlmModelCapabilities,
): string[] {
  // 按固定顺序读取能力开关
  return (Object.keys(CAPABILITY_LABELS) as Array<keyof LocalLlmModelCapabilities>)
    .filter((key) => capabilities[key])
    .map((key) => CAPABILITY_LABELS[key]);
}
