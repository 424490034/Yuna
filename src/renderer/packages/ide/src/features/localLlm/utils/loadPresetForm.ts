/**
 * 模型加载预设：表单初始值与预设回填。
 */
import type { LocalLlmLoadPreset, LocalLlmModelSummary } from '../../../../../../../shared/localLlm/contracts';
import type { LoadPresetFormState } from './loadPresetTypes';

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
