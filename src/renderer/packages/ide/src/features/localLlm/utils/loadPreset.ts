/**
 * 模型加载预设的表单状态与纯转换逻辑。
 *
 * 只发送契约声明且当前模块声明支持的高级参数，未支持的字段不进入请求体。
 */
import {
  LOCAL_LLM_KV_CACHE_TYPES,
  LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
  type LocalLlmBackendKind,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmKvCacheType,
  type LocalLlmLoadPreset,
  type LocalLlmLoraSelection,
  type LocalLlmModelSummary,
} from '../../../../../../../shared/localLlm/contracts';
import { BACKEND_LABELS } from './labels';

// 预设表单的数值与布尔字段状态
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
}

// 后端下拉选项
export interface BackendOption {
  // 后端类型
  value: LocalLlmBackendKind;
  // 展示文案
  label: string;
}

// 数值是否可作为预设字段发送
function asFiniteNumber(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

// 生成加载表单的初始值
export function createLoadPresetForm(model: LocalLlmModelSummary): LoadPresetFormState {
  return {
    backend: undefined,
    contextSize: model.contextLength ?? null,
    gpuLayers: null,
    threads: null,
    batchSize: null,
    ubatchSize: null,
    flashAttention: undefined,
    kvCacheType: undefined,
    mmap: undefined,
    ropeFrequencyBase: null,
    ropeFrequencyScale: null,
    tensorSplit: '',
    parallel: null,
    seed: null,
    mainGpu: null,
    numExpertsUsed: null,
    idleTimeoutMs: null,
    readinessTimeoutMs: null,
    lora: [],
  };
}

// 解析张量切分比例文本
export function parseTensorSplit(text: string): number[] | undefined {
  // 支持逗号、中文逗号与空白分隔
  const parts = text
    .split(/[,，\s]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map(Number);
  if (parts.length === 0 || parts.some((part) => !Number.isFinite(part) || part <= 0)) {
    return undefined;
  }
  return parts;
}

// 按能力支持情况把表单转换为加载预设
export function buildLoadPreset(
  form: LoadPresetFormState,
  capabilities: LocalLlmCapabilitiesResponse | null,
): LocalLlmLoadPreset {
  // 预设对象，未填写的字段保持缺省
  const preset: LocalLlmLoadPreset = {};
  // 当前模块支持的高级参数
  const support = capabilities?.advancedParameters;
  if (form.backend) {
    preset.backend = form.backend;
  }
  // 上下文长度
  const contextSize = asFiniteNumber(form.contextSize);
  if (support?.contextSize && contextSize !== undefined && contextSize >= 1) {
    preset.contextSize = Math.trunc(contextSize);
  }
  // GPU 分层数
  const gpuLayers = asFiniteNumber(form.gpuLayers);
  if (support?.gpuLayers && gpuLayers !== undefined && gpuLayers >= 0) {
    preset.gpuLayers = Math.trunc(gpuLayers);
  }
  // 线程数
  const threads = asFiniteNumber(form.threads);
  if (support?.threads && threads !== undefined && threads >= 1) {
    preset.threads = Math.trunc(threads);
  }
  // 批次大小
  const batchSize = asFiniteNumber(form.batchSize);
  if (support?.batchSize && batchSize !== undefined && batchSize >= 1) {
    preset.batchSize = Math.trunc(batchSize);
  }
  // 微批次大小
  const ubatchSize = asFiniteNumber(form.ubatchSize);
  if (support?.ubatchSize && ubatchSize !== undefined && ubatchSize >= 1) {
    preset.ubatchSize = Math.trunc(ubatchSize);
  }
  // Flash Attention
  if (support?.flashAttention && typeof form.flashAttention === 'boolean') {
    preset.flashAttention = form.flashAttention;
  }
  // 键值缓存量化
  if (support?.kvCacheQuantization && form.kvCacheType) {
    preset.kvCacheType = form.kvCacheType;
  }
  // 内存映射
  if (support?.mmap && typeof form.mmap === 'boolean') {
    preset.mmap = form.mmap;
  }
  // RoPE 缩放参数
  const ropeFrequencyBase = asFiniteNumber(form.ropeFrequencyBase);
  const ropeFrequencyScale = asFiniteNumber(form.ropeFrequencyScale);
  if (support?.ropeScaling && ropeFrequencyBase !== undefined && ropeFrequencyBase > 0) {
    preset.ropeFrequencyBase = ropeFrequencyBase;
  }
  if (support?.ropeScaling && ropeFrequencyScale !== undefined && ropeFrequencyScale > 0) {
    preset.ropeFrequencyScale = ropeFrequencyScale;
  }
  // 多卡张量切分
  const tensorSplit = support?.tensorSplit ? parseTensorSplit(form.tensorSplit) : undefined;
  if (tensorSplit) {
    preset.tensorSplit = tensorSplit;
  }
  // 并行槽位、随机种子、主显卡与专家数量
  const parallel = asFiniteNumber(form.parallel);
  const seed = asFiniteNumber(form.seed);
  const mainGpu = asFiniteNumber(form.mainGpu);
  const numExpertsUsed = asFiniteNumber(form.numExpertsUsed);
  if (parallel !== undefined && parallel >= 1) {
    preset.parallel = Math.trunc(parallel);
  }
  if (seed !== undefined) {
    preset.seed = Math.trunc(seed);
  }
  if (mainGpu !== undefined && mainGpu >= 0) {
    preset.mainGpu = Math.trunc(mainGpu);
  }
  if (numExpertsUsed !== undefined && numExpertsUsed >= 0) {
    preset.numExpertsUsed = Math.trunc(numExpertsUsed);
  }
  // LoRA 选择；只在模块声明支持且确有选中项时发送
  if (support?.lora && form.lora.length > 0) {
    preset.lora = form.lora.map((item) => ({
      file: item.file,
      ...(typeof item.scale === 'number' && Number.isFinite(item.scale)
        ? { scale: item.scale }
        : {}),
    }));
  }
  // 空闲卸载阈值
  const idleTimeoutMs = asFiniteNumber(form.idleTimeoutMs);
  if (idleTimeoutMs !== undefined && idleTimeoutMs >= 0) {
    preset.idleTimeoutMs = Math.trunc(idleTimeoutMs);
  }
  // 就绪等待阈值低于契约下限时钳制到下限
  const readinessTimeoutMs = asFiniteNumber(form.readinessTimeoutMs);
  if (readinessTimeoutMs !== undefined) {
    preset.readinessTimeoutMs = Math.max(
      LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
      Math.trunc(readinessTimeoutMs),
    );
  }
  return preset;
}

// 生成可用后端下拉选项
export function getBackendOptions(
  capabilities: LocalLlmCapabilitiesResponse | null,
): BackendOption[] {
  // 只列出当前可用的后端
  return (capabilities?.backends ?? [])
    .filter((backend) => backend.available)
    .map((backend) => ({
      value: backend.kind,
      label: BACKEND_LABELS[backend.kind],
    }));
}

// 生成键值缓存量化下拉选项
export function getKvCacheOptions(): Array<{ value: LocalLlmKvCacheType; label: string }> {
  return LOCAL_LLM_KV_CACHE_TYPES.map((type) => ({
    value: type,
    label: type.toUpperCase(),
  }));
}
