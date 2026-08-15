// info Claude 工具参数字段（权限/推理强度 + env 开关 + attribution 隐藏）

import { useMemo } from 'react';
import { Switch } from 'antd';
import {
  CLAUDE_PERMISSION_MODES,
  CLAUDE_REASONING_EFFORTS,
  CLAUDE_TOGGLE_FIELDS,
  PERMISSION_MODE_OPTIONS,
  REASONING_EFFORT_OPTIONS,
} from '../../constants/toolFields';
import {
  FieldRow,
  SelectField,
  ToggleRow,
  ToggleText,
  isClaudeToggleActive,
  readEnv,
  readSection,
  updateSectionField,
  withRemovedKey,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info Claude 工具参数字段（权限模式 + 推理强度 + env 开关 + attribution 隐藏开关）
export function ClaudeFields({ config, onChange }: FieldsProps) {
  const { updateField, updateEnvField } = useToolFieldActions(config, onChange);
  // info 渲染内容（env/permissions/attribution 在 memo 内读取，避免外部重建对象）
  const render = useMemo(() => {
    const env = readEnv(config);
    const permissions = readSection(config.permissions);
    const attribution = readSection(config.attribution);
    const hideAttribution = attribution.commit === '' && attribution.pr === '';
    return (
      <>
        <FieldRow>
          <SelectField
            label="权限模式"
            value={
              typeof permissions.defaultMode === 'string'
                ? permissions.defaultMode
                : undefined
            }
            placeholder="选择权限模式"
            options={CLAUDE_PERMISSION_MODES.map((mode) => ({
              value: mode,
              label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
            }))}
            onChange={(value) =>
              onChange(
                updateSectionField(config, 'permissions', 'defaultMode', value),
              )
            }
          />
          <SelectField
            label="推理强度"
            value={
              typeof config.effortLevel === 'string'
                ? config.effortLevel
                : undefined
            }
            placeholder="选择推理强度"
            options={CLAUDE_REASONING_EFFORTS.map((effort) => ({
              value: effort,
              label: REASONING_EFFORT_OPTIONS[effort] ?? effort,
            }))}
            onChange={(value) => updateField('effortLevel', value)}
          />
        </FieldRow>
        {CLAUDE_TOGGLE_FIELDS.map(({ envKey, label, onValue }) => (
          <ToggleRow key={envKey}>
            <Switch
              size="small"
              checked={isClaudeToggleActive(env[envKey], onValue)}
              onChange={(active) =>
                updateEnvField(envKey, active ? onValue : undefined)
              }
            />
            <ToggleText>{label}</ToggleText>
          </ToggleRow>
        ))}
        <ToggleRow>
          <Switch
            size="small"
            checked={hideAttribution}
            onChange={(active) =>
              onChange(
                active
                  ? { ...config, attribution: { commit: '', pr: '' } }
                  : withRemovedKey(config, 'attribution'),
              )
            }
          />
          <ToggleText>隐藏 commit/PR 署名</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange, updateField, updateEnvField]);
  return render;
}
