// info 工具参数表单共享件：styled 字段组件 + 读写辅助 + 字段更新 hook

import { useCallback } from 'react';
import styled from 'styled-components';
import { Select } from 'antd';
import { FontSize } from '../../../../../vendor/renderer/packages/ide/src/styles/FontSize';
import { codeCliTheme } from '../../codeCliTheme';

// info 字段组件公共 props（各工具字段组件统一接收）
export interface FieldsProps {
  // info 配置对象（configBlob）
  config: Record<string, unknown>;
  // info 变更回调（直接替换 config 对象）
  onChange: (next: Record<string, unknown>) => void;
}

// info 字段容器（一行两列，窄屏换行）
export const FieldRow = styled.div`
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
`;

// info 字段组
export const FieldGroup = styled.div`
  margin-bottom: 12px;
`;

// info 字段标签
export const FieldLabel = styled.div`
  margin-bottom: 6px;
  font-size: ${FontSize.XSmall};
  color: ${codeCliTheme.textSecondary};
`;

// info 开关行
export const ToggleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
`;

// info 开关文本
export const ToggleText = styled.span`
  font-size: ${FontSize.Small};
  color: ${codeCliTheme.textPrimary};
`;

// info 字段下拉（固定宽度，显式 string 泛型保持 onChange 推断）
export const ToolSelect = styled(Select<string>)`
  width: 240px;
`;

// info 下拉字段（未选择显示占位）
export function SelectField({
  label,
  value,
  options,
  placeholder,
  onChange,
}: {
  // info 字段标签
  label: string;
  // info 当前值
  value?: string;
  // info 可选项
  options: { label: string; value: string }[];
  // info 占位文案
  placeholder: string;
  // info 变更回调（清空时传 undefined）
  onChange: (value?: string) => void;
}) {
  return (
    <FieldGroup>
      <FieldLabel>{label}</FieldLabel>
      <ToolSelect
        placeholder={placeholder}
        allowClear
        value={value}
        onChange={(next: string) => onChange(next ?? undefined)}
        options={options}
      />
    </FieldGroup>
  );
}

// info 删除 config 键（值为空/未设置时移除，保持配置干净）
export function withRemovedKey(
  config: Record<string, unknown>,
  key: string,
): Record<string, unknown> {
  // info 浅拷贝后删除目标键
  const next = { ...config };
  delete next[key];
  return next;
}

// info 读取 config 的 env 段（非对象时返回空对象）
export function readEnv(config: Record<string, unknown>): Record<string, unknown> {
  return config.env && typeof config.env === 'object' ? (config.env as Record<string, unknown>) : {};
}

// info 读取嵌套 section 值（非对象时返回空对象）
export function readSection(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

// info Claude env 开关读回判定（兼容字符串值与历史布尔值）
export function isClaudeToggleActive(value: unknown, onValue: string): boolean {
  return value === onValue || value === true || value === 'true';
}

// info 更新嵌套 section 字段（Gemini/Qwen 的 general/tools 等层级）
export function updateSectionField(
  config: Record<string, unknown>,
  section: string,
  key: string,
  value: unknown,
): Record<string, unknown> {
  // info 拷贝顶层配置
  const next = { ...config };
  // info 拷贝目标 section（不存在时新建空对象）
  const sectionObj =
    next[section] && typeof next[section] === 'object'
      ? { ...(next[section] as Record<string, unknown>) }
      : {};
  if (value === undefined) delete sectionObj[key];
  else sectionObj[key] = value;
  // info section 为空时整体移除，保持配置干净
  if (Object.keys(sectionObj).length === 0) delete next[section];
  else next[section] = sectionObj;
  return next;
}

// info 工具字段更新动作集合（各工具字段组件共用）
export function useToolFieldActions(
  config: Record<string, unknown>,
  onChange: (next: Record<string, unknown>) => void,
): {
  // info 顶层字段更新（undefined 时移除键）
  updateField: (key: string, value: unknown) => void;
  // info 布尔开关更新（false 时移除键）
  toggleField: (key: string, active: boolean) => void;
  // info env 段字段更新（undefined 时移除键并清理空 env 段）
  updateEnvField: (key: string, value: unknown) => void;
  // info Qwen 权限 autoMode 更新（保留 autoMode 其它键）
  updateQwenAutoMode: (active: boolean) => void;
} {
  // info 工具字段更新辅助（undefined 时移除键）
  const updateField = useCallback(
    (key: string, value: unknown) => {
      const next =
        value === undefined ? withRemovedKey(config, key) : { ...config, [key]: value };
      onChange(next);
    },
    [config, onChange],
  );

  // info 布尔开关辅助（false 时移除键，保持白名单校验通过）
  const toggleField = useCallback(
    (key: string, active: boolean) =>
      updateField(key, active ? true : undefined),
    [updateField],
  );

  // info env 段字段更新（undefined 时移除键并清理空 env 段）
  const updateEnvField = useCallback(
    (key: string, value: unknown) => {
      // info 拷贝 env 段后更新目标键
      const nextEnv = { ...readEnv(config) };
      if (value === undefined) delete nextEnv[key];
      else nextEnv[key] = value;
      // info env 段为空时整体移除
      const next = { ...config };
      if (Object.keys(nextEnv).length > 0) next.env = nextEnv;
      else delete next.env;
      onChange(next);
    },
    [config, onChange],
  );

  // info Qwen 权限 autoMode 更新（保留 autoMode 其它键）
  const updateQwenAutoMode = useCallback(
    (active: boolean) => {
      // info 拷贝 permissions/autoMode 两级后更新 classifyAllShell
      const permissions = readSection(config.permissions);
      const nextAutoMode = { ...readSection(permissions.autoMode) };
      if (active) nextAutoMode.classifyAllShell = true;
      else delete nextAutoMode.classifyAllShell;
      // info autoMode/permissions 为空时逐级移除
      const nextPermissions = { ...permissions };
      if (Object.keys(nextAutoMode).length > 0)
        nextPermissions.autoMode = nextAutoMode;
      else delete nextPermissions.autoMode;
      const next = { ...config };
      if (Object.keys(nextPermissions).length > 0)
        next.permissions = nextPermissions;
      else delete next.permissions;
      onChange(next);
    },
    [config, onChange],
  );

  return { updateField, toggleField, updateEnvField, updateQwenAutoMode };
}
