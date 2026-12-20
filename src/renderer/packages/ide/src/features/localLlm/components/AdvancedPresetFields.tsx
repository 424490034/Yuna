/**
 * 加载预设的高级参数字段，只展示当前模块声明支持的能力。
 */
import type { ReactElement } from 'react';
import { Input } from 'antd';
import {
  LOCAL_LLM_MIN_READINESS_TIMEOUT_MS,
  type LocalLlmCapabilitiesResponse,
  type LocalLlmKvCacheType,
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
  // 更新表单片段
  onChange: (patch: Partial<LoadPresetFormState>) => void;
}

// 高级参数字段
export function AdvancedPresetFields(
  props: AdvancedPresetFieldsProps,
): ReactElement {
  // 解构表单与回调
  const { form, capabilities, loraFiles, onChange } = props;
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
