/**
 * 加载预设的高级参数字段，只展示当前模块声明支持的能力。
 */
import type { ReactElement } from 'react';
import { Input } from 'antd';
import {
  LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmCpuMoeMode,
  type LocalLlmDraftGpu,
  type LocalLlmDraftKind,
  type LocalLlmDraftSampling,
  type LocalLlmKvCacheType,
  type LocalLlmThinkingMode,
} from '../../../../../../../shared/localLlm/contracts';
import {
  getKvCacheOptions,
  type LoadPresetFormState,
} from '../utils/loadPreset';
import { LoraSelectionField } from './LoraSelectionField';
import {
  BooleanField,
  Field,
  FieldGrid,
  FieldHint,
  FieldLabel,
  NumberField,
  SelectField,
} from './PresetField';

// 高级参数字段属性
interface AdvancedPresetFieldsProps {
  // 表单状态
  form: LoadPresetFormState;
  // 当前模块能力
  capabilities: LocalLlmCapabilitiesResponse | null;
  // 可选的 LoRA 文件相对路径
  loraFiles: readonly string[];
  // 当前模型是否有视觉投影器
  hasMmproj: boolean;
  // 当前模型是否有草稿模型
  hasDraft: boolean;
  // 更新表单片段
  onChange: (patch: Partial<LoadPresetFormState>) => void;
}

// 草稿算法选项
const DRAFT_KIND_OPTIONS: Array<{ value: LocalLlmDraftKind; label: string }> = [
  { value: 'draft-simple', label: '简单草稿' },
  { value: 'draft-eagle3', label: 'EAGLE-3' },
  { value: 'draft-mtp', label: 'MTP' },
];

// 草稿采样方式选项
const DRAFT_SAMPLING_OPTIONS: Array<{ value: LocalLlmDraftSampling; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'greedy', label: '贪心' },
  { value: 'probabilistic', label: '概率采样' },
];

// 草稿模型放置选项
const DRAFT_GPU_OPTIONS: Array<{ value: LocalLlmDraftGpu; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'gpu', label: 'GPU' },
  { value: 'cpu', label: 'CPU' },
];

// MoE 专家卸载选项
const CPU_MOE_OPTIONS: Array<{ value: LocalLlmCpuMoeMode; label: string }> = [
  { value: 'off', label: '关闭' },
  { value: 'all', label: '全部专家在 CPU' },
  { value: 'custom', label: '前 N 层专家在 CPU' },
];

// 思考模式选项
const THINKING_OPTIONS: Array<{ value: LocalLlmThinkingMode; label: string }> = [
  { value: 'auto', label: '自动' },
  { value: 'on', label: '开启' },
  { value: 'off', label: '关闭' },
];

// 高级参数字段
export function AdvancedPresetFields(
  props: AdvancedPresetFieldsProps,
): ReactElement {
  // 解构表单与回调
  const { form, capabilities, loraFiles, hasMmproj, hasDraft, onChange } = props;
  // 当前模块支持的高级参数
  const support = capabilities?.advancedParameters;
  // 键值缓存量化选项
  const kvOptions = getKvCacheOptions();
  // 可用显卡数量
  const gpuCount = capabilities?.hardware.gpus.length ?? 0;

  return (
    <>
      <FieldGrid>
      {support?.batchSize ? (
        <NumberField
          label="批次大小"
          value={form.batchSize}
          min={1}
          precision={0}
          onChange={(batchSize) => onChange({ batchSize })}
        />
      ) : null}
      {support?.ubatchSize ? (
        <NumberField
          label="微批次大小"
          value={form.ubatchSize}
          min={1}
          precision={0}
          onChange={(ubatchSize) => onChange({ ubatchSize })}
        />
      ) : null}
      {support?.flashAttention ? (
        <BooleanField
          label="Flash Attention"
          value={form.flashAttention}
          onChange={(flashAttention) => onChange({ flashAttention })}
        />
      ) : null}
      {support?.kvCacheQuantization ? (
        <SelectField<LocalLlmKvCacheType>
          label="键值缓存量化"
          value={form.kvCacheType}
          options={kvOptions}
          onChange={(kvCacheType) => onChange({ kvCacheType })}
        />
      ) : null}
      {support?.kvCacheQuantization ? (
        <SelectField<LocalLlmKvCacheType>
          label="K 缓存量化"
          value={form.kvCacheTypeK}
          options={kvOptions}
          onChange={(kvCacheTypeK) => onChange({ kvCacheTypeK })}
        />
      ) : null}
      {support?.kvCacheQuantization ? (
        <SelectField<LocalLlmKvCacheType>
          label="V 缓存量化"
          value={form.kvCacheTypeV}
          options={kvOptions}
          onChange={(kvCacheTypeV) => onChange({ kvCacheTypeV })}
        />
      ) : null}
      {support?.visionProjector && hasMmproj ? (
        <BooleanField
          label="视觉投影器"
          value={form.useMmproj}
          onChange={(useMmproj) => onChange({ useMmproj })}
        />
      ) : null}
      {support?.visionProjector && hasMmproj ? (
        <BooleanField
          label="视觉投影器留 CPU"
          value={form.mmprojOnCpu}
          onChange={(mmprojOnCpu) => onChange({ mmprojOnCpu })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <BooleanField
          label="草稿模型投机解码"
          value={form.useDraft}
          onChange={(useDraft) => onChange({ useDraft })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmDraftKind>
          label="草稿算法"
          value={form.draftKind}
          options={DRAFT_KIND_OPTIONS}
          onChange={(draftKind) => onChange({ draftKind })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <NumberField
          label="草稿 token 数"
          value={form.draftTokens ?? null}
          min={1}
          max={64}
          precision={0}
          onChange={(draftTokens) => onChange({ draftTokens })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <NumberField
          label="最少草稿 token 数"
          value={form.draftMinTokens ?? null}
          min={0}
          max={64}
          precision={0}
          onChange={(draftMinTokens) => onChange({ draftMinTokens })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <NumberField
          label="草稿最低概率"
          value={form.draftPMin ?? null}
          min={0}
          max={1}
          step={0.05}
          precision={2}
          onChange={(draftPMin) => onChange({ draftPMin })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmDraftSampling>
          label="草稿采样"
          value={form.draftSampling}
          options={DRAFT_SAMPLING_OPTIONS}
          onChange={(draftSampling) => onChange({ draftSampling })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmDraftGpu>
          label="草稿模型位置"
          value={form.draftGpu}
          options={DRAFT_GPU_OPTIONS}
          onChange={(draftGpu) => onChange({ draftGpu })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmKvCacheType>
          label="草稿 K 缓存"
          value={form.draftCacheTypeK}
          options={kvOptions}
          onChange={(draftCacheTypeK) => onChange({ draftCacheTypeK })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmKvCacheType>
          label="草稿 V 缓存"
          value={form.draftCacheTypeV}
          options={kvOptions}
          onChange={(draftCacheTypeV) => onChange({ draftCacheTypeV })}
        />
      ) : null}
      {support?.speculativeDecoding ? (
        <BooleanField
          label="N-gram 重复文本加速"
          value={form.ngramSimple}
          onChange={(ngramSimple) => onChange({ ngramSimple })}
        />
      ) : null}
      {support?.moeOffload ? (
        <SelectField<LocalLlmCpuMoeMode>
          label="MoE 专家卸载"
          value={form.cpuMoeMode}
          options={CPU_MOE_OPTIONS}
          onChange={(cpuMoeMode) => onChange({ cpuMoeMode })}
        />
      ) : null}
      {support?.moeOffload && form.cpuMoeMode === 'custom' ? (
        <NumberField
          label="CPU 卸载专家层数"
          value={form.cpuMoeLayers ?? null}
          min={0}
          precision={0}
          onChange={(cpuMoeLayers) => onChange({ cpuMoeLayers })}
        />
      ) : null}
      {support?.mmap ? (
        <BooleanField
          label="内存映射"
          value={form.mmap}
          onChange={(mmap) => onChange({ mmap })}
        />
      ) : null}
      {support?.ropeScaling ? (
        <NumberField
          label="RoPE 频率基数"
          value={form.ropeFrequencyBase}
          min={1}
          onChange={(ropeFrequencyBase) => onChange({ ropeFrequencyBase })}
        />
      ) : null}
      {support?.ropeScaling ? (
        <NumberField
          label="RoPE 频率缩放"
          value={form.ropeFrequencyScale}
          min={0}
          step={0.1}
          precision={3}
          onChange={(ropeFrequencyScale) => onChange({ ropeFrequencyScale })}
        />
      ) : null}
      {support?.tensorSplit ? (
        <Field>
          <FieldLabel>张量切分比例</FieldLabel>
          <Input
            value={form.tensorSplit}
            placeholder="例如 0.5, 0.5"
            aria-label="张量切分比例"
            onChange={(event) => onChange({ tensorSplit: event.target.value })}
          />
          <FieldHint>多卡按比例填写，例如 0.5, 0.5。</FieldHint>
        </Field>
      ) : null}
      <NumberField
        label="并行槽位"
        value={form.parallel}
        min={1}
        precision={0}
        onChange={(parallel) => onChange({ parallel })}
      />
      <NumberField
        label="随机种子"
        value={form.seed}
        precision={0}
        onChange={(seed) => onChange({ seed })}
      />
      {gpuCount > 1 ? (
        <NumberField
          label="主显卡序号"
          value={form.mainGpu}
          min={0}
          max={gpuCount - 1}
          precision={0}
          onChange={(mainGpu) => onChange({ mainGpu })}
        />
      ) : null}
      <NumberField
        label="专家数量"
        value={form.numExpertsUsed}
        min={0}
        precision={0}
        onChange={(numExpertsUsed) => onChange({ numExpertsUsed })}
      />
      <NumberField
        label="空闲卸载阈值（毫秒）"
        value={form.idleTimeoutMs}
        min={0}
        step={60000}
        precision={0}
        onChange={(idleTimeoutMs) => onChange({ idleTimeoutMs })}
      />
      <NumberField
        label="就绪等待阈值（毫秒）"
        value={form.readinessTimeoutMs}
        min={LOCAL_LLM_MIN_READINESS_TIMEOUT_MS}
        step={30000}
        precision={0}
        hint="首次请求就绪等待不得低于 300000 毫秒。"
        onChange={(readinessTimeoutMs) => onChange({ readinessTimeoutMs })}
      />
      {support?.mlock ? (
        <BooleanField
          label="锁定内存（mlock）"
          value={form.mlock}
          onChange={(mlock) => onChange({ mlock })}
        />
      ) : null}
      {support?.thinking ? (
        <SelectField<LocalLlmThinkingMode>
          label="思考模式"
          value={form.thinking}
          options={THINKING_OPTIONS}
          onChange={(thinking) => onChange({ thinking })}
        />
      ) : null}
      {support?.thinking && form.thinking !== 'off' ? (
        <Field>
          <FieldLabel>思考强度</FieldLabel>
          <Input
            value={form.reasoningEffort ?? ''}
            placeholder="例如 low / high"
            aria-label="思考强度"
            onChange={(event) => onChange({ reasoningEffort: event.target.value })}
          />
          <FieldHint>由模型聊天模板决定可用等级。</FieldHint>
        </Field>
      ) : null}
      {support?.extraArgs ? (
        <Field>
          <FieldLabel>额外 llama-server 参数</FieldLabel>
          <Input
            value={form.extraArgs ?? ''}
            placeholder="例如 --cache-reuse 256"
            aria-label="额外 llama-server 参数"
            onChange={(event) => onChange({ extraArgs: event.target.value })}
          />
          <FieldHint>空格分隔；带空格的参数请使用引号包裹。</FieldHint>
        </Field>
      ) : null}
      {support?.chatTemplate ? (
        <Field>
          <FieldLabel>自定义聊天模板</FieldLabel>
          <Input.TextArea
            value={form.chatTemplate ?? ''}
            autoSize={{ minRows: 2, maxRows: 6 }}
            placeholder="Jinja 模板文本；留空使用模型自带模板"
            aria-label="自定义聊天模板"
            onChange={(event) => onChange({ chatTemplate: event.target.value })}
          />
        </Field>
      ) : null}
    </FieldGrid>
      {support?.lora ? (
        <LoraSelectionField
          files={loraFiles}
          value={form.lora}
          onChange={(lora) => onChange({ lora })}
        />
      ) : null}
    </>
  );
}
