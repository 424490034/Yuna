// info DeepSeek Harness 工具参数字段（Agent 预设 + 权限模式 + 危险模式警告）
// info 字段平铺在 config 顶层（agentPreset / permissionMode），与 shared types 的 DSH 设置一致
import { useMemo } from 'react';
import { Alert } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';
import {
  DEEPSEEK_HARNESS_AGENT_PRESETS,
  DEEPSEEK_HARNESS_PERMISSION_MODES,
  normalizeDeepSeekHarnessSettings,
} from '../../../../../../../../../../../shared/types/codeCli';
import { useI18n } from '../../../../../i18n';
import { FieldRow, SelectField } from './shared';
import type { FieldsProps } from './shared';

// info Agent 预设选项 key 前缀
const AGENT_PRESET_KEY_PREFIX = 'settings.codeCli.dialog.dsh.preset.';

// info 权限模式选项 key 前缀
const PERMISSION_MODE_KEY_PREFIX = 'settings.codeCli.dialog.dsh.mode.';

// info 权限模式说明文案 key 前缀
const PERMISSION_HINT_KEY_PREFIX = 'settings.codeCli.dialog.dsh.hint.';

// info DeepSeek Harness 工具参数字段
export function DeepSeekHarnessFields({ config, onChange }: FieldsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 归一化 DSH 设置（非法值回退默认，保证写盘安全）
  const settings = useMemo(() => normalizeDeepSeekHarnessSettings(config), [config]);

  return (
    <>
      <FieldRow>
        <SelectField
          label={t('settings.codeCli.dialog.dsh.agentPresetLabel')}
          value={settings.agentPreset}
          placeholder={t('settings.codeCli.dialog.dsh.agentPresetPlaceholder')}
          options={DEEPSEEK_HARNESS_AGENT_PRESETS.map((preset) => ({
            value: preset,
            label: t(`${AGENT_PRESET_KEY_PREFIX}${preset}`),
          }))}
          onChange={(agentPreset) =>
            agentPreset
              ? onChange({ ...settings, agentPreset })
              : onChange({ ...settings, agentPreset: 'inherit' })
          }
        />
        <SelectField
          label={t('settings.codeCli.dialog.dsh.permissionModeLabel')}
          value={settings.permissionMode}
          placeholder={t('settings.codeCli.dialog.dsh.permissionModePlaceholder')}
          options={DEEPSEEK_HARNESS_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: t(`${PERMISSION_MODE_KEY_PREFIX}${mode}`),
          }))}
          onChange={(permissionMode) =>
            permissionMode
              ? onChange({ ...settings, permissionMode })
              : onChange({ ...settings, permissionMode: 'workspace-write' })
          }
        />
      </FieldRow>
      {settings.permissionMode === 'danger-full-access' && (
        // info 危险权限模式警示条
        <Alert
          type="warning"
          showIcon
          icon={<ExclamationCircleOutlined />}
          message={t(`${PERMISSION_HINT_KEY_PREFIX}danger-full-access`)}
        />
      )}
    </>
  );
}
