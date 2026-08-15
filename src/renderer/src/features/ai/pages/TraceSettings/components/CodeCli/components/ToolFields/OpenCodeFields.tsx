// info OpenCode 工具参数字段（权限模式 + 自动压缩 + 推理开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import {
  OPEN_CODE_PERMISSION_MODES,
  PERMISSION_MODE_OPTIONS,
} from '../../constants/toolFields';
import {
  SelectField,
  ToggleRow,
  ToggleText,
  readEnv,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info OpenCode 工具参数字段（权限模式 + 自动压缩 + 推理 env 开关）
export function OpenCodeFields({ config, onChange }: FieldsProps) {
  const { updateField, toggleField, updateEnvField } = useToolFieldActions(
    config,
    onChange,
  );
  // info 渲染内容（env 在 memo 内读取，避免外部重建对象）
  const render = useMemo(() => {
    const env = readEnv(config);
    return (
      <>
        <SelectField
          label="权限模式"
          value={
            typeof config.permissionMode === 'string'
              ? config.permissionMode
              : undefined
          }
          placeholder="选择权限模式"
          options={OPEN_CODE_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
          }))}
          onChange={(value) => updateField('permissionMode', value)}
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={config.autoCompact === true}
            onChange={(active) => toggleField('autoCompact', active)}
          />
          <ToggleText>自动压缩</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={env.OPENCODE_REASONING === 'true'}
            onChange={(active) =>
              updateEnvField('OPENCODE_REASONING', active ? 'true' : undefined)
            }
          />
          <ToggleText>启用推理</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, updateField, toggleField, updateEnvField]);
  return render;
}
