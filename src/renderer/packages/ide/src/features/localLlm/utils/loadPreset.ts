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
  type LocalLlmCpuMoeMode,
  type LocalLlmDraftGpu,
  type LocalLlmDraftKind,
  type LocalLlmDraftSampling,
  type LocalLlmKvCacheType,
  type LocalLlmLoadPreset,
  type LocalLlmLoraSelection,
  type LocalLlmModelSummary,
  type LocalLlmThinkingMode,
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
    draftTokens: null,
    draftMinTokens: null,
    draftPMin: null,
    cpuMoeLayers: null,
    extraArgs: '',
  };
}

// 把已保存的加载预设还原为表单状态，供按模式覆盖设置编辑使用
export function loadPresetToForm(
  preset: LocalLlmLoadPreset,
  model: LocalLlmModelSummary,
): LoadPresetFormState {
  // 以模型默认表单为底，再用预设里已有的字段覆盖
  const form = createLoadPresetForm(model);
  if (preset.backend) {
    form.backend = preset.backend;
  }
  if (typeof preset.contextSize === 'number') {
    form.contextSize = preset.contextSize;
  }
  if (typeof preset.gpuLayers === 'number') {
    form.gpuLayers = preset.gpuLayers;
  }
  if (typeof preset.threads === 'number') {
    form.threads = preset.threads;
  }
  if (typeof preset.batchSize === 'number') {
    form.batchSize = preset.batchSize;
  }
  if (typeof preset.ubatchSize === 'number') {
    form.ubatchSize = preset.ubatchSize;
  }
  if (typeof preset.flashAttention === 'boolean') {
    form.flashAttention = preset.flashAttention;
  }
  if (preset.kvCacheType) {
    form.kvCacheType = preset.kvCacheType;
  }
  if (preset.kvCacheTypeK) {
    form.kvCacheTypeK = preset.kvCacheTypeK;
  }
  if (preset.kvCacheTypeV) {
    form.kvCacheTypeV = preset.kvCacheTypeV;
  }
  if (typeof preset.mmap === 'boolean') {
    form.mmap = preset.mmap;
  }
  if (typeof preset.ropeFrequencyBase === 'number') {
    form.ropeFrequencyBase = preset.ropeFrequencyBase;
  }
  if (typeof preset.ropeFrequencyScale === 'number') {
    form.ropeFrequencyScale = preset.ropeFrequencyScale;
  }
  if (preset.tensorSplit) {
    form.tensorSplit = preset.tensorSplit.join(',');
  }
  if (typeof preset.parallel === 'number') {
    form.parallel = preset.parallel;
  }
  if (typeof preset.seed === 'number') {
    form.seed = preset.seed;
  }
  if (typeof preset.mainGpu === 'number') {
    form.mainGpu = preset.mainGpu;
  }
  if (typeof preset.numExpertsUsed === 'number') {
    form.numExpertsUsed = preset.numExpertsUsed;
  }
  if (typeof preset.idleTimeoutMs === 'number') {
    form.idleTimeoutMs = preset.idleTimeoutMs;
  }
  if (typeof preset.readinessTimeoutMs === 'number') {
    form.readinessTimeoutMs = preset.readinessTimeoutMs;
  }
  if (preset.lora) {
    form.lora = preset.lora.map((item) => ({
      file: item.file,
      ...(typeof item.scale === 'number' ? { scale: item.scale } : {}),
    }));
  }
  if (typeof preset.useMmproj === 'boolean') {
    form.useMmproj = preset.useMmproj;
  }
  if (typeof preset.mmprojOnCpu === 'boolean') {
    form.mmprojOnCpu = preset.mmprojOnCpu;
  }
  if (typeof preset.useDraft === 'boolean') {
    form.useDraft = preset.useDraft;
  }
  if (preset.draftKind) {
    form.draftKind = preset.draftKind;
  }
  if (typeof preset.draftTokens === 'number') {
    form.draftTokens = preset.draftTokens;
  }
  if (typeof preset.draftMinTokens === 'number') {
    form.draftMinTokens = preset.draftMinTokens;
  }
  if (typeof preset.draftPMin === 'number') {
    form.draftPMin = preset.draftPMin;
  }
  if (preset.draftSampling) {
    form.draftSampling = preset.draftSampling;
  }
  if (preset.draftGpu) {
    form.draftGpu = preset.draftGpu;
  }
  if (preset.draftCacheTypeK) {
    form.draftCacheTypeK = preset.draftCacheTypeK;
  }
  if (preset.draftCacheTypeV) {
    form.draftCacheTypeV = preset.draftCacheTypeV;
  }
  if (preset.cpuMoeMode) {
    form.cpuMoeMode = preset.cpuMoeMode;
  }
  if (typeof preset.cpuMoeLayers === 'number') {
    form.cpuMoeLayers = preset.cpuMoeLayers;
  }
  if (typeof preset.mlock === 'boolean') {
    form.mlock = preset.mlock;
  }
  if (typeof preset.chatTemplate === 'string') {
    form.chatTemplate = preset.chatTemplate;
  }
  if (preset.extraArgs && preset.extraArgs.length > 0) {
    form.extraArgs = preset.extraArgs
      .map((arg) => (/[\s"']/.test(arg) ? `"${arg}"` : arg))
      .join(' ');
  }
  if (preset.thinking) {
    form.thinking = preset.thinking;
  }
  if (typeof preset.reasoningEffort === 'string') {
    form.reasoningEffort = preset.reasoningEffort;
  }
  if (typeof preset.ngramSimple === 'boolean') {
    form.ngramSimple = preset.ngramSimple;
  }
  return form;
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

// 解析额外参数文本，支持双引号与单引号包裹的片段
export function parseExtraArgs(text: string): string[] {
  const args: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  for (const match of text.matchAll(pattern)) {
    const value = match[1] ?? match[2] ?? match[3] ?? '';
    if (value.length > 0) {
      args.push(value);
    }
  }
  return args;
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
  // K/V 分别量化覆盖
  if (support?.kvCacheQuantization) {
    if (form.kvCacheTypeK) {
      preset.kvCacheTypeK = form.kvCacheTypeK;
    }
    if (form.kvCacheTypeV) {
      preset.kvCacheTypeV = form.kvCacheTypeV;
    }
  }
  // 视觉投影器开关
  if (support?.visionProjector) {
    if (typeof form.useMmproj === 'boolean') {
      preset.useMmproj = form.useMmproj;
    }
    if (typeof form.mmprojOnCpu === 'boolean') {
      preset.mmprojOnCpu = form.mmprojOnCpu;
    }
  }
  // 草稿模型投机解码
  if (support?.speculativeDecoding) {
    if (typeof form.useDraft === 'boolean') {
      preset.useDraft = form.useDraft;
    }
    if (form.draftKind) {
      preset.draftKind = form.draftKind;
    }
    if (typeof form.draftTokens === 'number' && form.draftTokens >= 1) {
      preset.draftTokens = Math.trunc(form.draftTokens);
    }
    if (typeof form.draftMinTokens === 'number' && form.draftMinTokens >= 0) {
      preset.draftMinTokens = Math.trunc(form.draftMinTokens);
    }
    if (
      typeof form.draftPMin === 'number' &&
      form.draftPMin >= 0 &&
      form.draftPMin <= 1
    ) {
      preset.draftPMin = form.draftPMin;
    }
    if (form.draftSampling) {
      preset.draftSampling = form.draftSampling;
    }
    if (form.draftGpu) {
      preset.draftGpu = form.draftGpu;
    }
    if (form.draftCacheTypeK) {
      preset.draftCacheTypeK = form.draftCacheTypeK;
    }
    if (form.draftCacheTypeV) {
      preset.draftCacheTypeV = form.draftCacheTypeV;
    }
    if (typeof form.ngramSimple === 'boolean') {
      preset.ngramSimple = form.ngramSimple;
    }
  }
  // MoE 专家 CPU 卸载
  if (support?.moeOffload) {
    if (form.cpuMoeMode) {
      preset.cpuMoeMode = form.cpuMoeMode;
    }
    if (
      form.cpuMoeMode === 'custom' &&
      typeof form.cpuMoeLayers === 'number' &&
      form.cpuMoeLayers >= 0
    ) {
      preset.cpuMoeLayers = Math.trunc(form.cpuMoeLayers);
    }
  }
  // 内存锁定
  if (support?.mlock && typeof form.mlock === 'boolean') {
    preset.mlock = form.mlock;
  }
  // 自定义聊天模板
  if (support?.chatTemplate && form.chatTemplate?.trim()) {
    preset.chatTemplate = form.chatTemplate.trim();
  }
  // 额外参数
  if (support?.extraArgs && form.extraArgs?.trim()) {
    const extraArgs = parseExtraArgs(form.extraArgs);
    if (extraArgs.length > 0) {
      preset.extraArgs = extraArgs;
    }
  }
  // 思考模式与强度
  if (support?.thinking) {
    if (form.thinking) {
      preset.thinking = form.thinking;
    }
    if (form.reasoningEffort?.trim() && form.thinking !== 'off') {
      preset.reasoningEffort = form.reasoningEffort.trim();
    }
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
