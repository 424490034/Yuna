/**
 * 加载预设的高级参数字段，只展示当前模块声明支持的能力。

 */
import { useMemo } from 'react';
import type { ReactElement } from 'react';
import { CPU_MOE_OPTIONS, THINKING_OPTIONS } from './presetFieldOptions';
import { Input } from 'antd';
import {
  type LocalLlmCapabilitiesResponse,
  type LocalLlmCpuMoeMode,
  type LocalLlmKvCacheType,
  type LocalLlmThinkingMode,
} from '../../../../../../../shared/localLlm/contracts';
import {
  getKvCacheOptions,
  type LoadPresetFormState,
} from '../utils/loadPreset';
import { LoraSelectionField } from './LoraSelectionField';
import { DraftPresetFields } from './DraftPresetFields';
import { MemoryPresetFields } from './MemoryPresetFields';
import {
  BooleanField,
  Field,
  FieldGrid,
  FieldHint,
  FieldLabel,
  NumberField,
  SelectField,
} from './PresetField';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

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

// 高级参数字段
export function AdvancedPresetFields(
  props: AdvancedPresetFieldsProps,
): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 解构表单与回调
  const { form, capabilities, loraFiles, hasMmproj, hasDraft, onChange } = props;
  // 当前模块支持的高级参数
  const support = capabilities?.advancedParameters;
  // 键值缓存量化选项
  const kvOptions = getKvCacheOptions();
  // 可用显卡数量
  const gpuCount = capabilities?.hardware.gpus.length ?? 0;
  // 当前语言下的 MoE 专家卸载选项
  const cpuMoeOptions = useMemo(
    () => CPU_MOE_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) })),
    [t],
  );
  // 当前语言下的思考模式选项
  const thinkingOptions = useMemo(
    () => THINKING_OPTIONS.map((option) => ({ value: option.value, label: t(option.labelKey) })),
    [t],
  );

  return (
    <>
      <FieldGrid>
      {support?.batchSize ? (
        <NumberField
          label={t('llm.批次大小')}
          value={form.batchSize}
          min={1}
          precision={0}
          onChange={(batchSize) => onChange({ batchSize })}
        />
      ) : null}
      {support?.ubatchSize ? (
        <NumberField
          label={t('llm.微批次大小')}
          value={form.ubatchSize}
          min={1}
          precision={0}
          onChange={(ubatchSize) => onChange({ ubatchSize })}
        />
      ) : null}
      {support?.flashAttention ? (
        <BooleanField
          label={t('llm.Flash Attention')}
          value={form.flashAttention}
          onChange={(flashAttention) => onChange({ flashAttention })}
        />
      ) : null}
      {support?.kvCacheQuantization ? (
        <SelectField<LocalLlmKvCacheType>
          label={t('llm.键值缓存量化')}
          value={form.kvCacheType}
          options={kvOptions}
          onChange={(kvCacheType) => onChange({ kvCacheType })}
        />
      ) : null}
      {support?.kvCacheQuantization ? (
        <SelectField<LocalLlmKvCacheType>
          label={t('llm.K 缓存量化')}
          value={form.kvCacheTypeK}
          options={kvOptions}
          onChange={(kvCacheTypeK) => onChange({ kvCacheTypeK })}
        />
      ) : null}
      {support?.kvCacheQuantization ? (
        <SelectField<LocalLlmKvCacheType>
          label={t('llm.V 缓存量化')}
          value={form.kvCacheTypeV}
          options={kvOptions}
          onChange={(kvCacheTypeV) => onChange({ kvCacheTypeV })}
        />
      ) : null}
      {support?.visionProjector && hasMmproj ? (
        <BooleanField
          label={t('llm.视觉投影器')}
          value={form.useMmproj}
          onChange={(useMmproj) => onChange({ useMmproj })}
        />
      ) : null}
      {support?.visionProjector && hasMmproj ? (
        <BooleanField
          label={t('llm.视觉投影器留 CPU')}
          value={form.mmprojOnCpu}
          onChange={(mmprojOnCpu) => onChange({ mmprojOnCpu })}
        />
      ) : null}
      <DraftPresetFields form={form} support={support ?? null} hasDraft={hasDraft} onChange={onChange} />
      {support?.moeOffload ? (
        <SelectField<LocalLlmCpuMoeMode>
          label={t('llm.MoE 专家卸载')}
          value={form.cpuMoeMode}
          options={cpuMoeOptions}
          onChange={(cpuMoeMode) => onChange({ cpuMoeMode })}
        />
      ) : null}
      {support?.moeOffload && form.cpuMoeMode === 'custom' ? (
        <NumberField
          label={t('llm.CPU 卸载专家层数')}
          value={form.cpuMoeLayers ?? null}
          min={0}
          precision={0}
          onChange={(cpuMoeLayers) => onChange({ cpuMoeLayers })}
        />
      ) : null}
      <MemoryPresetFields form={form} support={support ?? null} gpuCount={gpuCount} onChange={onChange} />
      {support?.thinking ? (
        <SelectField<LocalLlmThinkingMode>
          label={t('llm.思考模式')}
          value={form.thinking}
          options={thinkingOptions}
          onChange={(thinking) => onChange({ thinking })}
        />
      ) : null}
      {support?.thinking && form.thinking !== 'off' ? (
        <Field>
          <FieldLabel>{t('llm.思考强度')}</FieldLabel>
          <Input
            value={form.reasoningEffort ?? ''}
            placeholder={t('llm.例如 low / high')}
            aria-label={t('llm.思考强度')}
            onChange={(event) => onChange({ reasoningEffort: event.target.value })}
          />
          <FieldHint>{t('llm.由模型聊天模板决定可用等级。')}</FieldHint>
        </Field>
      ) : null}
      {support?.extraArgs ? (
        <Field>
          <FieldLabel>{t('llm.额外 llama-server 参数')}</FieldLabel>
          <Input
            value={form.extraArgs ?? ''}
            placeholder={t('llm.例如 --cache-reuse 256')}
            aria-label={t('llm.额外 llama-server 参数')}
            onChange={(event) => onChange({ extraArgs: event.target.value })}
          />
          <FieldHint>{t('llm.空格分隔；带空格的参数请使用引号包裹。')}</FieldHint>
        </Field>
      ) : null}
      {support?.chatTemplate ? (
        <Field>
          <FieldLabel>{t('llm.自定义聊天模板')}</FieldLabel>
          <Input.TextArea
            value={form.chatTemplate ?? ''}
            autoSize={{ minRows: 2, maxRows: 6 }}
            placeholder={t('llm.Jinja 模板文本；留空使用模型自带模板')}
            aria-label={t('llm.自定义聊天模板')}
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
