// info Codex 工具参数字段（权限/推理强度 + 三个开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import {
  CODEX_PERMISSION_MODES,
  CODEX_REASONING_EFFORTS,
  PERMISSION_MODE_OPTIONS,
  REASONING_EFFORT_OPTIONS,
} from '../../constants/toolFields';
import {
  FieldRow,
  SelectField,
  ToggleRow,
  ToggleText,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info Codex 工具参数字段（权限 + 推理强度 + 目标/远程压缩/响应存储开关）
export function CodexFields({ config, onChange }: FieldsProps) {
  const { updateField, toggleField } = useToolFieldActions(config, onChange);
  // info 渲染内容（权限/推理强度 + 三个业务开关）
  const render = useMemo(
    () => (
      <>
        <FieldRow>
          <SelectField
            label="权限模式"
            value={
              typeof config.permissionMode === 'string'
                ? config.permissionMode
                : undefined
            }
            placeholder="选择权限模式"
            options={CODEX_PERMISSION_MODES.map((mode) => ({
              value: mode,
              label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
            }))}
            onChange={(value) => updateField('permissionMode', value)}
          />
          <SelectField
            label="推理强度"
            value={
              typeof config.reasoningEffort === 'string'
                ? config.reasoningEffort
                : undefined
            }
            placeholder="选择推理强度"
            options={CODEX_REASONING_EFFORTS.map((effort) => ({
              value: effort,
              label: REASONING_EFFORT_OPTIONS[effort] ?? effort,
            }))}
            onChange={(value) => updateField('reasoningEffort', value)}
          />
        </FieldRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.goalMode === true}
            onChange={(active) => toggleField('goalMode', active)}
          />
          <ToggleText>目标模式</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.remoteCompaction === true}
            onChange={(active) => toggleField('remoteCompaction', active)}
          />
          <ToggleText>远程压缩</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.disableResponseStorage === true}
            onChange={(active) => toggleField('disableResponseStorage', active)}
          />
          <ToggleText>禁用响应存储</ToggleText>
        </ToggleRow>
      </>
    ),
    [config, updateField, toggleField],
  );
  return render;
}
