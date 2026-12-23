// info Claude 工具参数字段（权限/推理强度 + env 开关 + attribution 隐藏）

import { useMemo, useState } from 'react';
import { Button, Switch } from 'antd';
import { useI18n } from '../../../../../i18n';
import {
  CLAUDE_PERMISSION_MODES,
  CLAUDE_REASONING_EFFORTS,
  CLAUDE_TOGGLE_FIELDS,
} from '../../toolFields';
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

// info 默认可见的 env 开关数量（超出部分折叠，渐进披露）
const DEFAULT_VISIBLE_TOGGLE_COUNT = 5;

// info 权限模式选项 key 前缀
const PERMISSION_MODE_KEY_PREFIX = 'settings.codeCli.dialog.permissionMode.';

// info 推理强度选项 key 前缀
const EFFORT_KEY_PREFIX = 'settings.codeCli.dialog.effort.';

// info env 开关标签 key 前缀
const TOGGLE_KEY_PREFIX = 'settings.codeCli.dialog.toggle.';

// info Claude 工具参数字段（权限模式 + 推理强度 + env 开关 + attribution 隐藏开关）
export function ClaudeFields({ config, onChange }: FieldsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 字段更新动作集合
  const { updateField, updateEnvField } = useToolFieldActions(config, onChange);
  // info 是否展开全部 env 开关（默认折叠多余项）
  const [showAllToggles, setShowAllToggles] = useState(false);
  // info 渲染内容（env/permissions/attribution 在 memo 内读取，避免外部重建对象）
  const render = useMemo(() => {
    // info env 段与 permissions/attribution section
    const env = readEnv(config);
    const permissions = readSection(config.permissions);
    const attribution = readSection(config.attribution);
    // info commit/PR 署名是否已隐藏（两键同时置空字符串）
    const hideAttribution = attribution.commit === '' && attribution.pr === '';
    // info 当前可见的 env 开关集合
    const visibleToggles = showAllToggles
      ? CLAUDE_TOGGLE_FIELDS
      : CLAUDE_TOGGLE_FIELDS.slice(0, DEFAULT_VISIBLE_TOGGLE_COUNT);
    // info 折叠状态下隐藏的开关数量（>0 时展示展开按钮）
    const hiddenToggleCount = CLAUDE_TOGGLE_FIELDS.length - DEFAULT_VISIBLE_TOGGLE_COUNT;
    return (
      <>
        <FieldRow>
          <SelectField
            label={t('settings.codeCli.dialog.permissionModeLabel')}
            value={
              typeof permissions.defaultMode === 'string'
                ? permissions.defaultMode
                : undefined
            }
            placeholder={t('settings.codeCli.dialog.selectPermissionMode')}
            options={CLAUDE_PERMISSION_MODES.map((mode) => ({
              value: mode,
              label: t(`${PERMISSION_MODE_KEY_PREFIX}${mode}`),
            }))}
            onChange={(value) =>
              onChange(
                updateSectionField(config, 'permissions', 'defaultMode', value),
              )
            }
          />
          <SelectField
            label={t('settings.codeCli.dialog.reasoningEffortLabel')}
            value={
              typeof config.effortLevel === 'string'
                ? config.effortLevel
                : undefined
            }
            placeholder={t('settings.codeCli.dialog.selectReasoningEffort')}
            options={CLAUDE_REASONING_EFFORTS.map((effort) => ({
              value: effort,
              label: t(`${EFFORT_KEY_PREFIX}${effort}`),
            }))}
            onChange={(value) => updateField('effortLevel', value)}
          />
        </FieldRow>
        {visibleToggles.map(({ envKey, onValue }) => (
          <ToggleRow key={envKey}>
            <Switch
              size="small"
              checked={isClaudeToggleActive(env[envKey], onValue)}
              onChange={(active) =>
                updateEnvField(envKey, active ? onValue : undefined)
              }
            />
            <ToggleText>{t(`${TOGGLE_KEY_PREFIX}${envKey}`)}</ToggleText>
          </ToggleRow>
        ))}
        {/* info attribution 隐藏开关随展开区一起披露 */}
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
            <ToggleText>{t('settings.codeCli.dialog.hideAttribution')}</ToggleText>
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
              {showAllToggles
                ? t('settings.codeCli.dialog.collapse')
                : t('settings.codeCli.dialog.expandMore', { count: hiddenToggleCount })}
            </Button>
          </ToggleRow>
        )}
      </>
    );
  }, [config, onChange, updateField, updateEnvField, showAllToggles, t]);
  return render;
}
