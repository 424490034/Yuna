/**
 * 高级加载预设的草稿模型字段组（投机解码）。
 */
import type { ReactElement } from 'react';
import type {
  LocalLlmCapabilities,
  LocalLlmDraftGpu,
  LocalLlmDraftSampling,
  LocalLlmKvCacheType,
} from '../../../../../../shared/localLlm/contracts';
import type { LoadPresetForm } from '../utils/loadPreset';
import { BooleanField, NumberField, SelectField } from './presetFieldKit';
import { DRAFT_GPU_OPTIONS, DRAFT_SAMPLING_OPTIONS, KV_OPTIONS } from './presetFieldOptions';

// 草稿字段组属性
interface DraftFieldsProps {
  form: LoadPresetForm;
  support: LocalLlmCapabilities | null;
  onChange: (patch: Partial<LoadPresetForm>) => void;
}

// 草稿模型相关字段
export function DraftFields(props: DraftFieldsProps): ReactElement {
  const { form, support } = props;
  const onChange = props.onChange;
  const hasDraft = form.useDraft;
  const kvOptions = KV_OPTIONS;
  return (
    <>
      {support?.speculativeDecoding ? (
        <BooleanField
          label="使用草稿模型"
          value={form.useDraft}
          onChange={(useDraft) => onChange({ useDraft })}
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
          label="草稿最少 token"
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
    </>
  );
}
