/**
 * 高级加载预设的草稿模型字段组（投机解码相关）。
 */
import { useMemo } from 'react';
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
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 草稿算法选项
const DRAFT_KIND_OPTIONS: Array<{ value: LocalLlmDraftKind; labelKey: string }> = [
  { value: 'draft-simple', labelKey: 'llm.简单草稿' },
  { value: 'draft-eagle3', labelKey: 'llm.EAGLE-3' },
  { value: 'draft-mtp', labelKey: 'llm.MTP' },
];

// 草稿采样方式选项
const DRAFT_SAMPLING_OPTIONS: Array<{ value: LocalLlmDraftSampling; labelKey: string }> = [
  { value: 'auto', labelKey: 'llm.自动' },
  { value: 'greedy', labelKey: 'llm.贪心' },
  { value: 'probabilistic', labelKey: 'llm.概率采样' },
];

// 草稿模型放置选项
const DRAFT_GPU_OPTIONS: Array<{ value: LocalLlmDraftGpu; labelKey: string }> = [
  { value: 'auto', labelKey: 'llm.自动' },
  { value: 'gpu', labelKey: 'llm.GPU' },
  { value: 'cpu', labelKey: 'llm.CPU' },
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
  // 界面文案翻译函数
  const t = useLocalLlmT();
  const { form, support, hasDraft, onChange } = props;
  // 键值缓存量化选项
  const kvOptions = getKvCacheOptions();
  // 当前语言下的草稿算法选项
  const draftKindOptions = useMemo(
    () => DRAFT_KIND_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) })),
    [t],
  );
  // 当前语言下的草稿采样方式选项
  const draftSamplingOptions = useMemo(
    () => DRAFT_SAMPLING_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) })),
    [t],
  );
  // 当前语言下的草稿模型放置选项
  const draftGpuOptions = useMemo(
    () => DRAFT_GPU_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) })),
    [t],
  );
  return (
    <>
      {support?.speculativeDecoding && hasDraft ? (
        <BooleanField
          label={t('llm.草稿模型投机解码')}
          value={form.useDraft}
          onChange={(useDraft) => onChange({ useDraft })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmDraftKind>
          label={t('llm.草稿算法')}
          value={form.draftKind}
          options={draftKindOptions}
          onChange={(draftKind) => onChange({ draftKind })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <NumberField
          label={t('llm.草稿 token 数')}
          value={form.draftTokens ?? null}
          min={1}
          max={64}
          precision={0}
          onChange={(draftTokens) => onChange({ draftTokens })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <NumberField
          label={t('llm.最少草稿 token 数')}
          value={form.draftMinTokens ?? null}
          min={0}
          max={64}
          precision={0}
          onChange={(draftMinTokens) => onChange({ draftMinTokens })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <NumberField
          label={t('llm.草稿最低概率')}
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
          label={t('llm.草稿采样')}
          value={form.draftSampling}
          options={draftSamplingOptions}
          onChange={(draftSampling) => onChange({ draftSampling })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmDraftGpu>
          label={t('llm.草稿模型位置')}
          value={form.draftGpu}
          options={draftGpuOptions}
          onChange={(draftGpu) => onChange({ draftGpu })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmKvCacheType>
          label={t('llm.草稿 K 缓存')}
          value={form.draftCacheTypeK}
          options={kvOptions}
          onChange={(draftCacheTypeK) => onChange({ draftCacheTypeK })}
        />
      ) : null}
      {support?.speculativeDecoding && hasDraft ? (
        <SelectField<LocalLlmKvCacheType>
          label={t('llm.草稿 V 缓存')}
          value={form.draftCacheTypeV}
          options={kvOptions}
          onChange={(draftCacheTypeV) => onChange({ draftCacheTypeV })}
        />
      ) : null}
      {support?.speculativeDecoding ? (
        <BooleanField
          label={t('llm.N-gram 重复文本加速')}
          value={form.ngramSimple}
          onChange={(ngramSimple) => onChange({ ngramSimple })}
        />
      ) : null}
    </>
  );
}
