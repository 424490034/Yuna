// info OpenCode 工具参数字段（权限模式 + 自动压缩 + 推理开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import { useI18n } from '../../../../../i18n';
import { OPEN_CODE_PERMISSION_MODES } from '../../toolFields';
import {
  SelectField,
  ToggleRow,
  ToggleText,
  readEnv,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info 权限模式选项 key 前缀
const PERMISSION_MODE_KEY_PREFIX = 'settings.codeCli.dialog.permissionMode.';

// info OpenCode 工具参数字段（权限模式 + 自动压缩 + 推理 env 开关）
export function OpenCodeFields({ config, onChange }: FieldsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 字段更新动作集合
  const { updateField, toggleField, updateEnvField } = useToolFieldActions(
    config,
    onChange,
  );
  // info 渲染内容（env 在 memo 内读取，避免外部重建对象）
  const render = useMemo(() => {
    // info env 段
    const env = readEnv(config);
    return (
      <>
        <SelectField
          label={t('settings.codeCli.dialog.permissionModeLabel')}
          value={
            typeof config.permissionMode === 'string'
              ? config.permissionMode
              : undefined
          }
          placeholder={t('settings.codeCli.dialog.selectPermissionMode')}
          options={OPEN_CODE_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: t(`${PERMISSION_MODE_KEY_PREFIX}${mode}`),
          }))}
          onChange={(value) => updateField('permissionMode', value)}
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={config.autoCompact === true}
            onChange={(active) => toggleField('autoCompact', active)}
          />
          <ToggleText>{t('settings.codeCli.dialog.opencodeToggle.autoCompact')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={env.OPENCODE_REASONING === 'true'}
            onChange={(active) =>
              updateEnvField('OPENCODE_REASONING', active ? 'true' : undefined)
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.opencodeToggle.reasoning')}</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, updateField, toggleField, updateEnvField, t]);
  return render;
}
