// info Claude 工具参数字段（权限/推理强度 + env 开关 + attribution 隐藏）

import { useMemo, useState } from 'react';
import { Button, Switch } from 'antd';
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

// info 默认可见的 env 开关数量（超出部分折叠，渐进披露；对齐 cherry DEFAULT_VISIBLE_TOGGLE_COUNT）
const DEFAULT_VISIBLE_TOGGLE_COUNT = 5;

// info Claude 工具参数字段（权限模式 + 推理强度 + env 开关 + attribution 隐藏开关）
export function ClaudeFields({ config, onChange }: FieldsProps) {
  const { updateField, updateEnvField } = useToolFieldActions(config, onChange);
  // info 是否展开全部 env 开关（默认折叠多余项）
  const [showAllToggles, setShowAllToggles] = useState(false);
  // info 渲染内容（env/permissions/attribution 在 memo 内读取，避免外部重建对象）
  const render = useMemo(() => {
    const env = readEnv(config);
    const permissions = readSection(config.permissions);
    const attribution = readSection(config.attribution);
    const hideAttribution = attribution.commit === '' && attribution.pr === '';
    const visibleToggles = showAllToggles
      ? CLAUDE_TOGGLE_FIELDS
      : CLAUDE_TOGGLE_FIELDS.slice(0, DEFAULT_VISIBLE_TOGGLE_COUNT);
    // info 折叠状态下隐藏的开关数量（>0 时展示展开按钮）
    const hiddenToggleCount = CLAUDE_TOGGLE_FIELDS.length - DEFAULT_VISIBLE_TOGGLE_COUNT;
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
        {visibleToggles.map(({ envKey, label, onValue }) => (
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
        {/* info attribution 隐藏开关随展开区一起披露（对齐 cherry 折叠语义） */}
        {showAllToggles && (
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
        )}
        {/* info 折叠展开切换按钮（仅在存在隐藏开关时展示） */}
        {hiddenToggleCount > 0 && (
          <ToggleRow>
            <Button
              type="link"
              size="small"
              onClick={() => setShowAllToggles((expanded) => !expanded)}
            >
              {showAllToggles ? '收起' : `展开更多（${hiddenToggleCount}）`}
            </Button>
          </ToggleRow>
        )}
      </>
    );
  }, [config, onChange, updateField, updateEnvField, showAllToggles]);
  return render;
}
