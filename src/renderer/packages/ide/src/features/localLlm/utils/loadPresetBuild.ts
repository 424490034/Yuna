/**
 * 模型加载预设：按能力支持情况把表单转换为预设请求体。
 */
import {
  LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmLoadPreset,
} from '../../../../../../../shared/localLlm/contracts';
import { parseExtraArgs, parseTensorSplit } from './loadPresetParse';
import type { LoadPresetFormState } from './loadPresetTypes';

// 数值是否可作为预设字段发送
function asFiniteNumber(value: number | null | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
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
  if (seed !== undefined && seed >= 0) {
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
