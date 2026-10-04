// info DeepSeek Harness 工具参数字段（Agent 预设 + 权限模式 + 危险模式警告）
// info 字段平铺在 config 顶层（agentPreset / permissionMode），与 shared types 的 DeepSeekHarnessSettings 保持一致
import { useMemo } from 'react';
import { Alert } from 'antd';
import { ExclamationCircleOutlined } from '@ant-design/icons';
import {
  DEEPSEEK_HARNESS_AGENT_PRESETS,
  DEEPSEEK_HARNESS_PERMISSION_MODES,
  normalizeDeepSeekHarnessSettings,
} from '../../../../../../../../shared/types/codeCli';
import { FieldRow, SelectField } from './shared';
import type { FieldsProps } from './shared';

// info Agent 预设选项中文文案（DSH 0.2.0 官方预设）
const AGENT_PRESET_OPTIONS: Record<string, string> = {
  inherit: '继承全局配置',
  standard: '标准',
  ptc: '代码优先（PTC）',
  minimal: '极简',
  cordis: 'Cordis',
};

// info 权限模式选项中文文案
const PERMISSION_MODE_OPTIONS: Record<string, string> = {
  'read-only': '只读',
  'workspace-write': '工作区可写',
  'danger-full-access': '完全访问（危险）',
};

// info 权限模式说明文案
const PERMISSION_MODE_HINTS: Record<string, string> = {
  'read-only': '只读模式，禁止任何文件写入。',
  'workspace-write': '允许在工作区内写入文件。',
  'danger-full-access': '允许读写工作区外的任意文件，可能对系统造成不可逆影响，请谨慎使用。',
};

/** DeepSeek Harness 工具参数字段 */
export function DeepSeekHarnessFields({ config, onChange }: FieldsProps) {
  // info 归一化 DSH 设置（非法值回退默认，保证写盘安全）
  const settings = useMemo(() => normalizeDeepSeekHarnessSettings(config), [config]);

  return (
    <>
      <FieldRow>
        <SelectField
          label="Agent 预设"
          value={settings.agentPreset}
          placeholder="选择 Agent 预设"
          options={DEEPSEEK_HARNESS_AGENT_PRESETS.map((preset) => ({
            value: preset,
            label: AGENT_PRESET_OPTIONS[preset] ?? preset,
          }))}
          onChange={(agentPreset) =>
            agentPreset
              ? onChange({ ...settings, agentPreset })
              : onChange({ ...settings, agentPreset: 'inherit' })
          }
        />
        <SelectField
          label="权限模式"
          value={settings.permissionMode}
          placeholder="选择权限模式"
          options={DEEPSEEK_HARNESS_PERMISSION_MODES.map((mode) => ({
            value: mode,
            label: PERMISSION_MODE_OPTIONS[mode] ?? mode,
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
          message={PERMISSION_MODE_HINTS['danger-full-access']}
        />
      )}
    </>
  );
}