/**
 * 高级加载预设的草稿模型字段组（投机解码相关）。
 */
import type { ReactElement } from 'react';
import type {
  LocalLlmCapabilitiesResponse,
  LocalLlmDraftGpu,
  LocalLlmDraftKind,
  LocalLlmDraftSampling,
  LocalLlmKvCacheType,
} from '../../../../../../../shared/localLlm/contracts';
import { getKvCacheOptions, type LoadPresetFormState } from '../utils/loadPreset';
import { BooleanField, NumberField, SelectField } from './PresetField';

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

// 草稿字段组属性
interface DraftPresetFieldsProps {
  form: LoadPresetFormState;
  support: LocalLlmCapabilitiesResponse['advancedParameters'] | null;
  hasDraft: boolean;
  onChange: (patch: Partial<LoadPresetFormState>) => void;
}

// 草稿模型字段组
export function DraftPresetFields(props: DraftPresetFieldsProps): ReactElement {
  const { form, support, hasDraft, onChange } = props;
  // 键值缓存量化选项
  const kvOptions = getKvCacheOptions();
  return (
    <>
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
    </>
  );
}
