// info Qwen 工具参数字段（审批模式 + 五个开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import { useI18n } from '../../../../../i18n';
import { QWEN_APPROVAL_MODES } from '../../toolFields';
import {
  SelectField,
  ToggleRow,
  ToggleText,
  readSection,
  updateSectionField,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info 审批模式选项 key 前缀
const PERMISSION_MODE_KEY_PREFIX = 'settings.codeCli.dialog.permissionMode.';

// info Qwen 工具参数字段（审批模式 + Vim/横幅/统计/更新/Shell 分类开关）
export function QwenFields({ config, onChange }: FieldsProps) {
  // info i18n 翻译函数
  const { t } = useI18n();
  // info 字段更新动作集合（Qwen 仅用 autoMode 更新）
  const { updateQwenAutoMode } = useToolFieldActions(config, onChange);
  // info 渲染内容（general/ui/privacy/permissions 在 memo 内读取）
  const render = useMemo(() => {
    // info general/ui/privacy/permissions 嵌套 section
    const general = readSection(config.general);
    const ui = readSection(config.ui);
    const privacy = readSection(config.privacy);
    const permissions = readSection(config.permissions);
    // info permissions.autoMode section
    const autoMode = readSection(permissions.autoMode);
    return (
      <>
        <SelectField
          label={t('settings.codeCli.dialog.qwen.approvalModeLabel')}
          value={
            config.tools && typeof config.tools === 'object'
              ? typeof (config.tools as Record<string, unknown>).approvalMode ===
                'string'
                ? ((config.tools as Record<string, unknown>)
                    .approvalMode as string)
                : undefined
              : undefined
          }
          placeholder={t('settings.codeCli.dialog.qwen.selectApprovalMode')}
          options={QWEN_APPROVAL_MODES.map((mode) => ({
            value: mode,
            label: t(`${PERMISSION_MODE_KEY_PREFIX}${mode}`),
          }))}
          onChange={(value) =>
            onChange(updateSectionField(config, 'tools', 'approvalMode', value))
          }
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={general.vimMode === true}
            onChange={(active) =>
              onChange(
                updateSectionField(config, 'general', 'vimMode', active ? true : undefined),
              )
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.qwenToggle.vimMode')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={ui.hideBanner === true}
            onChange={(active) =>
              onChange(
                updateSectionField(config, 'ui', 'hideBanner', active ? true : undefined),
              )
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.qwenToggle.hideBanner')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={privacy.usageStatisticsEnabled === false}
            onChange={(active) =>
              onChange(
                updateSectionField(
                  config,
                  'privacy',
                  'usageStatisticsEnabled',
                  active ? undefined : false,
                ),
              )
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.qwenToggle.usageStatistics')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={general.enableAutoUpdate === false}
            onChange={(active) =>
              onChange(
                updateSectionField(
                  config,
                  'general',
                  'enableAutoUpdate',
                  active ? undefined : false,
                ),
              )
            }
          />
          <ToggleText>{t('settings.codeCli.dialog.qwenToggle.autoUpdate')}</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={autoMode.classifyAllShell === true}
            onChange={(active) => updateQwenAutoMode(active)}
          />
          <ToggleText>{t('settings.codeCli.dialog.qwenToggle.classifyAllShell')}</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange, updateQwenAutoMode, t]);
  return render;
}
