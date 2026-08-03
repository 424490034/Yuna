// info Claude 权限子模式选择器组件
// info 5 档单选按钮（Default / Accept Edits / Bypass Permissions / Plan / Auto）

import React from 'react';
import { Radio } from 'antd';
import type { ClaudePermissionMode } from '../../../../../../../../../main/utils/aiRuntime/runtimes/claudeCode/normalizeClaudePermissionMode';

// info 组件属性
interface ClaudePermissionModeSelectorProps {
  value: ClaudePermissionMode;
  onChange: (mode: ClaudePermissionMode) => void;
  visible: boolean;
}

// info 权限模式选项列表
const MODE_OPTIONS: { value: ClaudePermissionMode; label: string }[] = [
  { value: 'default', label: 'Default' },
  { value: 'acceptEdits', label: 'Accept Edits' },
  { value: 'bypassPermissions', label: 'Bypass Permissions' },
  { value: 'plan', label: 'Plan' },
  { value: 'auto', label: 'Auto' },
];

/**
 * Claude 权限子模式选择器
 * 提供 5 档权限模式切换，仅在 visible 为 true 时渲染
 */
export const ClaudePermissionModeSelector: React.FC<ClaudePermissionModeSelectorProps> = ({
  value,
  onChange,
  visible,
}) => {
  if (!visible) return null;

  return (
    <Radio.Group
      value={value}
      onChange={(e) => onChange(e.target.value)}
      optionType="button"
      size="small"
    >
      {MODE_OPTIONS.map((opt) => (
        <Radio.Button key={opt.value} value={opt.value}>
          {opt.label}
        </Radio.Button>
      ))}
    </Radio.Group>
  );
};