// info Kimi 工具参数字段（权限模式 + 五个开关）

import { useMemo } from 'react';
import { Switch } from 'antd';
import {
  KIMI_PERMISSION_MODES,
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

// info Kimi 工具参数字段（权限模式 + 计划/遥测/思考/压缩/后台开关）
export function KimiFields({ config, onChange }: FieldsProps) {
  const { updateField, toggleField } = useToolFieldActions(config, onChange);
  // info 渲染内容（thinking/background/experimental 在 memo 内读取）
  const render = useMemo(() => {
    const thinking = readSection(config.thinking);
    const background = readSection(config.background);
    const experimental = readSection(config.experimental);
    return (
      <>
        <SelectField
          label="权限模式"
          value={
            typeof config.default_permission_mode === 'string'
              ? config.default_permission_mode
              : undefined
          }
          placeholder="选择权限模式"
          options={KIMI_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
          }))}
          onChange={(value) => updateField('default_permission_mode', value)}
        />
        <ToggleRow>
          <Switch
            size="small"
            checked={config.default_plan_mode === true}
            onChange={(active) => toggleField('default_plan_mode', active)}
          />
          <ToggleText>计划模式</ToggleText>
        </ToggleRow>
        <ToggleRow>
          <Switch
            size="small"
            checked={config.telemetry === false}
            onChange={(active) => updateField('telemetry', active ? undefined : false)}
          />
          <ToggleText>禁用遥测</ToggleText>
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
          <ToggleText>思考模式</ToggleText>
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
          <ToggleText>微型压缩</ToggleText>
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
          <ToggleText>退出后保持后台任务</ToggleText>
        </ToggleRow>
      </>
    );
  }, [config, onChange, toggleField, updateField]);
  return render;
}
