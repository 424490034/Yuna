/**
 * 加载预设转换测试。
 */
import type { LocalLlmCapabilitiesResponse } from '../../../../../../../shared/localLlm/contracts';
import {
  buildLoadPreset,
  createLoadPresetForm,
  getBackendOptions,
  getKvCacheOptions,
  loadPresetToForm,
  parseExtraArgs,
  parseTensorSplit,
  type LoadPresetFormState,
} from '../utils/loadPreset';
import { READY_SNAPSHOT, makeModel } from './helpers/localLlmTestUtils';

// 完整填写的高级表单
const FULL_FORM: LoadPresetFormState = {
  backend: 'cuda',
  contextSize: 4096,
  gpuLayers: 20,
  threads: 8,
  batchSize: 512,
  ubatchSize: 128,
  flashAttention: true,
  kvCacheType: 'q8_0',
  mmap: false,
  ropeFrequencyBase: 10000,
  ropeFrequencyScale: 0.5,
  tensorSplit: '0.5, 0.5',
  parallel: 2,
  seed: 42,
  mainGpu: 0,
  numExpertsUsed: 4,
  idleTimeoutMs: 60000,
  readinessTimeoutMs: 400000,
  lora: [],
};

// 关闭全部高级参数支持的能力对象
const NO_ADVANCED_CAPABILITIES: LocalLlmCapabilitiesResponse = {
  ...(READY_SNAPSHOT.capabilities as LocalLlmCapabilitiesResponse),
  advancedParameters: {
    contextSize: false,
    gpuLayers: false,
    threads: false,
    batchSize: false,
    ubatchSize: false,
    flashAttention: false,
    kvCacheQuantization: false,
    mmap: false,
    ropeScaling: false,
    tensorSplit: false,
    lora: false,
    visionProjector: false,
    speculativeDecoding: false,
    moeOffload: false,
    mlock: false,
    chatTemplate: false,
    extraArgs: false,
    thinking: false,
  },
};

describe('加载预设纯逻辑', () => {
  it('初始表单只带入模型上下文长度', () => {
    const form = createLoadPresetForm(makeModel({ contextLength: 8192 }));
    expect(form.contextSize).toBe(8192);
    expect(form.backend).toBeUndefined();
    expect(form.gpuLayers).toBeNull();
    expect(form.tensorSplit).toBe('');
  });

  it('按支持情况把完整表单转换为加载预设', () => {
    const preset = buildLoadPreset(FULL_FORM, READY_SNAPSHOT.capabilities);
    expect(preset).toEqual({
      backend: 'cuda',
      contextSize: 4096,
      gpuLayers: 20,
      threads: 8,
      batchSize: 512,
      ubatchSize: 128,
      flashAttention: true,
      kvCacheType: 'q8_0',
      mmap: false,
      ropeFrequencyBase: 10000,
      ropeFrequencyScale: 0.5,
      tensorSplit: [0.5, 0.5],
      parallel: 2,
      seed: 42,
      mainGpu: 0,
      numExpertsUsed: 4,
      idleTimeoutMs: 60000,
      readinessTimeoutMs: 400000,
    });
  });

  it('能力不支持的高级字段不进入请求体', () => {
    const preset = buildLoadPreset(FULL_FORM, NO_ADVANCED_CAPABILITIES);
    expect(preset.backend).toBe('cuda');
    expect(preset.parallel).toBe(2);
    expect(preset.contextSize).toBeUndefined();
    expect(preset.gpuLayers).toBeUndefined();
    expect(preset.threads).toBeUndefined();
    expect(preset.batchSize).toBeUndefined();
    expect(preset.ubatchSize).toBeUndefined();
    expect(preset.flashAttention).toBeUndefined();
    expect(preset.kvCacheType).toBeUndefined();
    expect(preset.mmap).toBeUndefined();
    expect(preset.ropeFrequencyBase).toBeUndefined();
    expect(preset.ropeFrequencyScale).toBeUndefined();
    expect(preset.tensorSplit).toBeUndefined();
  });

  it('就绪等待阈值低于契约下限时钳制到 300000 毫秒', () => {
    const preset = buildLoadPreset(
      { ...FULL_FORM, readinessTimeoutMs: 1000 },
      READY_SNAPSHOT.capabilities,
    );
    expect(preset.readinessTimeoutMs).toBe(300000);
  });

  it('选中的 LoRA 仅在能力支持时进入加载预设', () => {
    const form = {
      ...FULL_FORM,
      lora: [{ file: 'adapters/style.gguf' }, { file: 'adapters/tone.gguf', scale: 0.8 }],
    };
    const preset = buildLoadPreset(form, READY_SNAPSHOT.capabilities);
    expect(preset.lora).toEqual([
      { file: 'adapters/style.gguf' },
      { file: 'adapters/tone.gguf', scale: 0.8 },
    ]);
    expect(buildLoadPreset(form, NO_ADVANCED_CAPABILITIES).lora).toBeUndefined();
  });

  it('视觉投影器、投机解码、MoE 卸载与 K/V 缓存按能力进入预设', () => {
    const form = {
      ...FULL_FORM,
      kvCacheTypeK: 'q8_0' as const,
      kvCacheTypeV: 'q4_0' as const,
      useMmproj: false,
      mmprojOnCpu: true,
      useDraft: true,
      draftKind: 'draft-mtp' as const,
      draftTokens: 8,
      draftMinTokens: 2,
      draftPMin: 0.4,
      draftSampling: 'greedy' as const,
      draftGpu: 'cpu' as const,
      draftCacheTypeK: 'q8_0' as const,
      draftCacheTypeV: 'q4_0' as const,
      ngramSimple: true,
      cpuMoeMode: 'custom' as const,
      cpuMoeLayers: 12,
    };
    const preset = buildLoadPreset(form, READY_SNAPSHOT.capabilities);
    expect(preset).toMatchObject({
      kvCacheTypeK: 'q8_0',
      kvCacheTypeV: 'q4_0',
      useMmproj: false,
      mmprojOnCpu: true,
      useDraft: true,
      draftKind: 'draft-mtp',
      draftTokens: 8,
      draftMinTokens: 2,
      draftPMin: 0.4,
      draftSampling: 'greedy',
      draftGpu: 'cpu',
      draftCacheTypeK: 'q8_0',
      draftCacheTypeV: 'q4_0',
      ngramSimple: true,
      cpuMoeMode: 'custom',
      cpuMoeLayers: 12,
    });
    const unsupported = buildLoadPreset(form, NO_ADVANCED_CAPABILITIES);
    expect(unsupported.kvCacheTypeK).toBeUndefined();
    expect(unsupported.useMmproj).toBeUndefined();
    expect(unsupported.useDraft).toBeUndefined();
    expect(unsupported.cpuMoeMode).toBeUndefined();
  });

  it('解析多卡张量切分比例', () => {
    expect(parseTensorSplit('0.5, 0.25，0.25')).toEqual([0.5, 0.25, 0.25]);
    expect(parseTensorSplit('')).toBeUndefined();
    expect(parseTensorSplit('0.5, abc')).toBeUndefined();
    expect(parseTensorSplit('0, 1')).toBeUndefined();
  });

  it('生成后端与键值缓存选项', () => {
    expect(getBackendOptions(READY_SNAPSHOT.capabilities)).toEqual([
      { value: 'cpu', label: 'CPU' },
      { value: 'cuda', label: 'CUDA' },
    ]);
    const kvOptions = getKvCacheOptions();
    expect(kvOptions).toHaveLength(7);
    expect(kvOptions).toContainEqual({ value: 'q8_0', label: 'Q8_0' });
  });

  it('mlock、聊天模板、额外参数与思考模式按能力进入预设', () => {
    const form = {
      ...FULL_FORM,
      mlock: true,
      chatTemplate: '  {{ template }}  ',
      extraArgs: '--cache-reuse 256 --alias "local model"',
      thinking: 'on' as const,
      reasoningEffort: 'high',
    };
    const preset = buildLoadPreset(form, READY_SNAPSHOT.capabilities);
    expect(preset).toMatchObject({
      mlock: true,
      chatTemplate: '{{ template }}',
      extraArgs: ['--cache-reuse', '256', '--alias', 'local model'],
      thinking: 'on',
      reasoningEffort: 'high',
    });
    const unsupported = buildLoadPreset(form, NO_ADVANCED_CAPABILITIES);
    expect(unsupported.mlock).toBeUndefined();
    expect(unsupported.chatTemplate).toBeUndefined();
    expect(unsupported.extraArgs).toBeUndefined();
    expect(unsupported.thinking).toBeUndefined();
    expect(parseExtraArgs("--x 'a b' \"c d\"")).toEqual(['--x', 'a b', 'c d']);
  });

  it('已保存的加载预设可还原为表单并再次生成相同预设', () => {
    const preset = buildLoadPreset(
      {
        ...FULL_FORM,
        mlock: true,
        chatTemplate: '{{ template }}',
        extraArgs: '--alias "local model"',
        thinking: 'on',
        reasoningEffort: 'high',
      },
      READY_SNAPSHOT.capabilities,
    );
    const model = makeModel({ contextLength: 8192 });
    const form = loadPresetToForm(preset, model);
    expect(form.backend).toBe('cuda');
    expect(form.gpuLayers).toBe(20);
    expect(form.tensorSplit).toBe('0.5,0.5');
    expect(form.extraArgs).toBe('--alias "local model"');
    expect(buildLoadPreset(form, READY_SNAPSHOT.capabilities)).toEqual(preset);
  });
});
