// info Gemini 工具参数字段（审批模式 + 四个开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import {
  GEMINI_APPROVAL_MODES,
  PERMISSION_MODE_OPTIONS,
} from '../../constants/toolFields';
import {
  SelectField,
  ToggleRow,
  ToggleText,
  readSection,
  updateSectionField,
} from './shared';
import type { FieldsProps } from './shared';

// info Gemini 工具参数字段（审批模式 + Vim/横幅/统计/检查点开关）
export function GeminiFields({ config, onChange }: FieldsProps) {
  // info 渲染内容（general/ui/privacy 在 memo 内读取，避免外部重建对象）
  const render = useMemo(() => {
    const general = readSection(config.general);
    const ui = readSection(config.ui);
    const privacy = readSection(config.privacy);
    return (
      <>
        <SelectField
          label="审批模式"
          value={
            config.general && typeof config.general === 'object'
              ? typeof (config.general as Record<string, unknown>)
                  .defaultApprovalMode === 'string'
                ? ((config.general as Record<string, unknown>)
                    .defaultApprovalMode as string)
                : undefined
              : undefined
          }
          placeholder="选择审批模式"
          options={GEMINI_APPROVAL_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
          }))}
          onChange={(value) =>
            onChange(
              updateSectionField(config, 'general', 'defaultApprovalMode', value),
            )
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
            checked={readSection(general.checkpointing).enabled === true}
            onChange={(active) =>
              onChange(
                updateSectionField(
                  config,
                  'general',
                  'checkpointing',
                  active ? { enabled: true } : undefined,
                ),
              )
            }
          />
          <ToggleText>会话检查点</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange]);
  return render;
}
