// info Qwen 工具参数字段（审批模式 + 五个开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import {
  QWEN_APPROVAL_MODES,
  PERMISSION_MODE_OPTIONS,
} from '../../constants/toolFields';
import {
  SelectField,
  ToggleRow,
  ToggleText,
  readSection,
  updateSectionField,
  useToolFieldActions,
} from './shared';
import type { FieldsProps } from './shared';

// info Qwen 工具参数字段（审批模式 + Vim/横幅/统计/更新/Shell 分类开关）
export function QwenFields({ config, onChange }: FieldsProps) {
  const { updateQwenAutoMode } = useToolFieldActions(config, onChange);
  // info 渲染内容（general/ui/privacy/permissions 在 memo 内读取）
  const render = useMemo(() => {
    const general = readSection(config.general);
    const ui = readSection(config.ui);
    const privacy = readSection(config.privacy);
    const permissions = readSection(config.permissions);
    const autoMode = readSection(permissions.autoMode);
    return (
      <>
        <SelectField
          label="审批模式"
          value={
            config.tools && typeof config.tools === 'object'
              ? typeof (config.tools as Record<string, unknown>).approvalMode ===
                'string'
                ? ((config.tools as Record<string, unknown>)
                    .approvalMode as string)
                : undefined
              : undefined
          }
          placeholder="选择审批模式"
          options={QWEN_APPROVAL_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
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
          <ToggleText>Vim 模式</ToggleText>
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
          <ToggleText>隐藏横幅</ToggleText>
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
          <ToggleText>禁用用量统计</ToggleText>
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
          <ToggleText>禁用自动更新</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={autoMode.classifyAllShell === true}
            onChange={(active) => updateQwenAutoMode(active)}
          />
          <ToggleText>分类全部 Shell 命令</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange, updateQwenAutoMode]);
  return render;
}
