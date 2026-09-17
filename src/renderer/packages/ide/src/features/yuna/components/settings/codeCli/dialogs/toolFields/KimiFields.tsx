// info Kimi 工具参数字段（权限模式 + 五个开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import { useI18n } from '../../../../../i18n';
import { KIMI_PERMISSION_MODES } from '../../toolFields';
import {
  SelectField,
  ToggleRow,
  ToggleText,
  readSection,
  updateSectionField,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info 权限模式选项 key 前缀
const PERMISSION_MODE_KEY_PREFIX = 'settings.codeCli.dialog.permissionMode.';

// info Kimi 工具参数字段（权限模式 + 计划/遥测/思考/压缩/后台开关）
export function KimiFields({ config, onChange }: FieldsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 字段更新动作集合
  const { updateField, toggleField } = useToolFieldActions(config, onChange);
  // info 渲染内容（thinking/background/experimental 在 memo 内读取）
  const render = useMemo(() => {
    // info thinking/background/experimental 嵌套 section
    const thinking = readSection(config.thinking);
    const background = readSection(config.background);
    const experimental = readSection(config.experimental);
    return (
      <>
        <SelectField
          label={t('settings.codeCli.dialog.permissionModeLabel')}
          value={
            typeof config.default_permission_mode === 'string'
              ? config.default_permission_mode
              : undefined
          }
          placeholder={t('settings.codeCli.dialog.selectPermissionMode')}
          options={KIMI_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: t(`${PERMISSION_MODE_KEY_PREFIX}${mode}`),
          }))}
          onChange={(value) => updateField('default_permission_mode', value)}
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={config.default_plan_mode === true}
            onChange={(active) => toggleField('default_plan_mode', active)}
          />
          <ToggleText>{t('settings.codeCli.dialog.kimiToggle.planMode')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.telemetry === false}
            onChange={(active) => updateField('telemetry', active ? undefined : false)}
          />
          <ToggleText>{t('settings.codeCli.dialog.kimiToggle.telemetry')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={thinking.enabled === true}
            onChange={(active) =>
              onChange(
                updateSectionField(config, 'thinking', 'enabled', active ? true : undefined),
              )
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.kimiToggle.thinking')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={experimental.micro_compaction === true}
            onChange={(active) =>
              onChange(
                updateSectionField(
                  config,
                  'experimental',
                  'micro_compaction',
                  active ? true : undefined,
                ),
              )
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.kimiToggle.microCompaction')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={background.keep_alive_on_exit === true}
            onChange={(active) =>
              onChange(
                updateSectionField(
                  config,
                  'background',
                  'keep_alive_on_exit',
                  active ? true : undefined,
                ),
              )
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.kimiToggle.keepAliveOnExit')}</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange, toggleField, updateField, t]);
  return render;
}
