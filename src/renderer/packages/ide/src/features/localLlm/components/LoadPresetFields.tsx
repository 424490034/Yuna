/**
 * 加载预设的基础参数字段与高级参数入口。
 */
import type { ReactElement } from 'react';
import { Button } from 'antd';
import { ThunderboltOutlined } from '@ant-design/icons';
import type {
  LocalLlmBackendKind,
  LocalLlmCapabilitiesResponse,
} from '../../../../../../../shared/localLlm/contracts';
import {
  getBackendOptions,
  type LoadPresetFormState,
} from '../utils/loadPreset';
import { AdvancedPresetFields } from './AdvancedPresetFields';
import { FieldGrid, NumberField, SelectField } from './PresetField';

// 加载预设字段属性
interface LoadPresetFieldsProps {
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
  // 是否展开高级参数
  advancedOpen: boolean;
  // 更新表单片段
  onChange: (patch: Partial<LoadPresetFormState>) => void;
  // 自动查找 GPU 层数
  onAutoGpuLayers?: () => void | Promise<void>;
  // 自动查找是否进行中
  autoGpuLayersLoading?: boolean;
  // 自动查找结果提示
  autoGpuLayersMessage?: string | null;
}

// 加载预设字段
export function LoadPresetFields(props: LoadPresetFieldsProps): ReactElement {
  // 解构表单与回调
  const { form, capabilities, onChange } = props;
  // 当前模块支持的高级参数
  const support = capabilities?.advancedParameters;
  // 可用后端
  const backendOptions = getBackendOptions(capabilities);

  return (
    <>
      <FieldGrid>
        <SelectField<LocalLlmBackendKind>
          label="推理后端"
          value={form.backend}
          options={backendOptions}
          onChange={(backend) => onChange({ backend })}
        />
        {support?.contextSize ? (
          <NumberField
            label="上下文长度"
            value={form.contextSize}
            min={1}
            step={1024}
            precision={0}
            onChange={(contextSize) => onChange({ contextSize })}
          />
        ) : null}
        {support?.gpuLayers ? (
          <NumberField
            label="GPU 分层数"
            value={form.gpuLayers}
            min={0}
            precision={0}
            hint={props.autoGpuLayersMessage ?? undefined}
            onChange={(gpuLayers) => onChange({ gpuLayers })}
            action={
              props.onAutoGpuLayers ? (
                <Button
                  type="text"
                  size="small"
                  icon={<ThunderboltOutlined />}
                  title="按显存预算自动选择 GPU 层数"
                  aria-label="按显存预算自动选择 GPU 层数"
                  loading={props.autoGpuLayersLoading}
                  disabled={props.autoGpuLayersLoading}
                  onClick={() => {
                    void props.onAutoGpuLayers?.();
                  }}
                />
              ) : undefined
            }
          />
        ) : null}
        {support?.threads ? (
          <NumberField
            label="线程数"
            value={form.threads}
            min={1}
            precision={0}
            onChange={(threads) => onChange({ threads })}
          />
        ) : null}
      </FieldGrid>
      {props.advancedOpen ? (
        <AdvancedPresetFields
          form={form}
          capabilities={capabilities}
          loraFiles={props.loraFiles}
          hasMmproj={props.hasMmproj}
          hasDraft={props.hasDraft}
          onChange={onChange}
        />
      ) : null}
    </>
  );
}
