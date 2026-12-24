/**
 * 加载预设的高级参数字段，只展示当前模块声明支持的能力。

 */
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
      <DraftPresetFields form={form} support={support ?? null} hasDraft={hasDraft} onChange={onChange} />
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
      <MemoryPresetFields form={form} support={support ?? null} gpuCount={gpuCount} onChange={onChange} />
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
