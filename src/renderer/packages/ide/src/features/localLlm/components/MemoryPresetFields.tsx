/**
 * 高级加载预设的显存与并行字段组。
 */
import type { ReactElement } from 'react';
import { Input } from 'antd';
import { LOCAL_LLM_MIN_READINESS_TIMEOUT_MS } from '../../../../../../../shared/localLlm/contracts';
import type { LoadPresetFormState } from '../utils/loadPreset';
import { BooleanField, Field, FieldHint, FieldLabel, NumberField } from './PresetField';

// 字段组属性
interface MemoryPresetFieldsProps {
  form: LoadPresetFormState;
  support: { mmap?: boolean; ropeScaling?: boolean; tensorSplit?: boolean; mlock?: boolean } | null;
  gpuCount: number;
  onChange: (patch: Partial<LoadPresetFormState>) => void;
}

// 显存与并行字段组
export function MemoryPresetFields(props: MemoryPresetFieldsProps): ReactElement {
  const { form, support, gpuCount, onChange } = props;
  return (
    <>
      {support?.mmap ? (
        <BooleanField label="内存映射" value={form.mmap} onChange={(mmap) => onChange({ mmap })} />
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
      <NumberField label="随机种子" value={form.seed} precision={0} onChange={(seed) => onChange({ seed })} />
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
    </>
  );
}
