// info Codex 工具参数字段（权限/推理强度 + 三个开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import { useI18n } from '../../../../../i18n';
import {
  CODEX_PERMISSION_MODES,
  CODEX_REASONING_EFFORTS,
} from '../../toolFields';
import {
  FieldRow,
  SelectField,
  ToggleRow,
  ToggleText,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info 权限模式选项 key 前缀
const PERMISSION_MODE_KEY_PREFIX = 'settings.codeCli.dialog.permissionMode.';

// info 推理强度选项 key 前缀
const EFFORT_KEY_PREFIX = 'settings.codeCli.dialog.effort.';

// info Codex 工具参数字段（权限 + 推理强度 + 目标/远程压缩/响应存储开关）
export function CodexFields({ config, onChange }: FieldsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 字段更新动作集合
  const { updateField, toggleField } = useToolFieldActions(config, onChange);
  // info 渲染内容（权限/推理强度 + 三个业务开关）
  const render = useMemo(
    () => (
      <>
        <FieldRow>
          <SelectField
            label={t('settings.codeCli.dialog.permissionModeLabel')}
            value={
              typeof config.permissionMode === 'string'
                ? config.permissionMode
                : undefined
            }
            placeholder={t('settings.codeCli.dialog.selectPermissionMode')}
            options={CODEX_PERMISSION_MODES.map((mode) => ({
              value: mode,
              label: t(`${PERMISSION_MODE_KEY_PREFIX}${mode}`),
            }))}
            onChange={(value) => updateField('permissionMode', value)}
          />
          <SelectField
            label={t('settings.codeCli.dialog.reasoningEffortLabel')}
            value={
              typeof config.reasoningEffort === 'string'
                ? config.reasoningEffort
                : undefined
            }
            placeholder={t('settings.codeCli.dialog.selectReasoningEffort')}
            options={CODEX_REASONING_EFFORTS.map((effort) => ({
              value: effort,
              label: t(`${EFFORT_KEY_PREFIX}${effort}`),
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
          <ToggleText>{t('settings.codeCli.dialog.codexToggle.goalMode')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.remoteCompaction === true}
            onChange={(active) => toggleField('remoteCompaction', active)}
          />
          <ToggleText>{t('settings.codeCli.dialog.codexToggle.remoteCompaction')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.disableResponseStorage === true}
            onChange={(active) => toggleField('disableResponseStorage', active)}
          />
          <ToggleText>{t('settings.codeCli.dialog.codexToggle.disableResponseStorage')}</ToggleText>
        </ToggleRow>
      </>
    ),
    [config, updateField, toggleField, t],
  );
  return render;
}
