/**
 * 七期设置渲染端模型：分区字段目录、扁平表单值互转、钳制与校验。
 */

import {
  DEFAULT_PHASE7_CAPABILITY_SETTINGS,
  type Phase7CapabilitySettings,
  type Phase7SettingBound,
} from '../../../shared/ide/capabilityPhase7Settings';
import { normalizePhase7CapabilitySettings } from '../../../shared/ide/capabilityPhase7Normalize';
import { PHASE7_RENDERER_SECTIONS } from './phase7SettingsCatalog';

/** 分区键（与共享设置契约一致） */
export type Phase7SettingsSectionKey = keyof Phase7CapabilitySettings;

/** 字段控件类型 */
export type Phase7SettingFieldKind = 'boolean' | 'number' | 'enum';

/** 扁平表单值 */
export type Phase7SettingValue = boolean | number | string;

/** 扁平表单值集合 */
export type Phase7SettingsFormValues = Record<string, Phase7SettingValue>;

/** 扁平表单错误映射 */
export type Phase7SettingsErrors = Record<string, string>;

/** 枚举选项 */
export interface Phase7SettingOption {
  /** 选项值 */
  value: string;
  /** 选项文案 */
  label: string;
}

/** 单个设置字段 */
export interface Phase7SettingsField {
  /** 分区键 */
  section: Phase7SettingsSectionKey;
  /** 分区内字段名 */
  name: string;
  /** 扁平路径（分区.字段） */
  path: string;
  /** 表单标签 */
  label: string;
  /** 字段说明 */
  description: string;
  /** 控件类型 */
  kind: Phase7SettingFieldKind;
  /** 默认值 */
  defaultValue: Phase7SettingValue;
  /** 数值边界 */
  bounds?: Phase7SettingBound;
  /** 枚举选项 */
  options?: readonly Phase7SettingOption[];
  /** 数值单位 */
  unit?: string;
}

/** 设置分区 */
export interface Phase7SettingsSection {
  /** 分区键 */
  key: Phase7SettingsSectionKey;
  /** 分区标题 */
  label: string;
  /** 分区说明 */
  description: string;
  /** 分区字段 */
  fields: readonly Phase7SettingsField[];
}

/** 渲染端七期设置分区目录 */
export const PHASE7_SETTINGS_SECTIONS: readonly Phase7SettingsSection[] =
  PHASE7_RENDERER_SECTIONS;

/** 全部字段的扁平列表 */
export const PHASE7_SETTINGS_FIELDS: readonly Phase7SettingsField[] =
  PHASE7_SETTINGS_SECTIONS.flatMap((section) => section.fields);

/** 读取分区字段原始值 */
function readSectionValue(
  section: Phase7CapabilitySettings[Phase7SettingsSectionKey],
  name: string,
): unknown {
  return (section as unknown as Record<string, unknown>)[name];
}

/** 生成扁平表单值：缺省与损坏分区自动回落安全默认 */
export function createPhase7SettingsFormValues(
  raw?: unknown,
): Phase7SettingsFormValues {
  // 归一化后的七期设置
  const normalized = normalizePhase7CapabilitySettings(raw);
  // 扁平表单值集合
  const values: Phase7SettingsFormValues = {};
  for (const field of PHASE7_SETTINGS_FIELDS) {
    // 当前字段在归一化设置中的取值
    const sectionValue = readSectionValue(normalized[field.section], field.name);
    values[field.path] = sectionValue as Phase7SettingValue;
  }
  return values;
}

/** 由扁平表单值构建归一化七期设置 */
export function buildPhase7SettingsFromForm(
  values: Phase7SettingsFormValues,
): Phase7CapabilitySettings {
  // 以默认值为底稿的分区对象
  const raw: Record<Phase7SettingsSectionKey, Record<string, unknown>> = {
    eval: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.eval },
    webkit: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.webkit },
    proTools: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.proTools },
    downloads: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.downloads },
    predict: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.predict },
    tiny: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.tiny },
    spotlight: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.spotlight },
    ovnfs: { ...DEFAULT_PHASE7_CAPABILITY_SETTINGS.ovnfs },
  };
  for (const field of PHASE7_SETTINGS_FIELDS) {
    // 当前字段的表单值
    const value = values[field.path];
    if (value !== undefined) {
      raw[field.section][field.name] = value;
    }
  }
  return normalizePhase7CapabilitySettings(raw);
}

/** 字段路径索引 */
const FIELD_INDEX: ReadonlyMap<string, Phase7SettingsField> = new Map(
  PHASE7_SETTINGS_FIELDS.map((field) => [field.path, field]),
);

/** 按扁平路径读取字段定义 */
export function getPhase7SettingsField(
  path: string,
): Phase7SettingsField | undefined {
  return FIELD_INDEX.get(path);
}

/** 校验单个字段值：合法返回空，非法返回中文错误 */
export function validatePhase7FieldValue(
  field: Phase7SettingsField,
  value: unknown,
): string | null {
  if (field.kind === 'boolean') {
    return typeof value === 'boolean' ? null : '请选择开关状态';
  }
  if (field.kind === 'enum') {
    return field.options?.some((option) => option.value === value)
      ? null
      : '取值不在允许范围';
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return '请输入有效数字';
  }
  if (!Number.isInteger(value)) {
    return '请输入整数';
  }
  if (field.bounds && value < field.bounds.min) {
    return `不能小于 ${field.bounds.min}`;
  }
  if (field.bounds && value > field.bounds.max) {
    return `不能大于 ${field.bounds.max}`;
  }
  return null;
}

/** 校验整张表单：按扁平路径返回错误映射 */
export function validatePhase7SettingsForm(
  values: Phase7SettingsFormValues,
): Phase7SettingsErrors {
  // 错误映射
  const errors: Phase7SettingsErrors = {};
  for (const field of PHASE7_SETTINGS_FIELDS) {
    // 当前字段错误
    const message = validatePhase7FieldValue(field, values[field.path]);
    if (message) {
      errors[field.path] = message;
    }
  }
  return errors;
}

/** 比较两份扁平表单值是否一致 */
export function isPhase7SettingsFormEqual(
  left: Phase7SettingsFormValues,
  right: Phase7SettingsFormValues,
): boolean {
  return PHASE7_SETTINGS_FIELDS.every(
    (field) => left[field.path] === right[field.path],
  );
}

/** 合并扁平表单值补丁 */
export function mergePhase7SettingsFormValues(
  base: Phase7SettingsFormValues,
  patch: Phase7SettingsFormValues,
): Phase7SettingsFormValues {
  return { ...base, ...patch };
}

/** 默认扁平表单值 */
export const PHASE7_SETTINGS_DEFAULT_VALUES: Phase7SettingsFormValues =
  createPhase7SettingsFormValues(DEFAULT_PHASE7_CAPABILITY_SETTINGS);
