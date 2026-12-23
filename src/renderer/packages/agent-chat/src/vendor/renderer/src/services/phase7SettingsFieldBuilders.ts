/**
 * 七期设置字段构造器：统一生成布尔、数值与枚举字段定义。
 */

import type { Phase7SettingBound } from '../../../shared/ide/capabilityPhase7Settings';
import type { Phase7SettingsField } from './phase7SettingsModel';

/** 布尔字段构造入参 */
export interface BooleanFieldInput {
  /** 所属分区 */
  section: Phase7SettingsField['section'];
  /** 分区内字段名 */
  name: string;
  /** 表单标签 */
  label: string;
  /** 字段说明 */
  description: string;
  /** 默认值 */
  defaultValue: boolean;
}

/** 数值字段构造入参 */
export interface NumberFieldInput {
  /** 所属分区 */
  section: Phase7SettingsField['section'];
  /** 分区内字段名 */
  name: string;
  /** 表单标签 */
  label: string;
  /** 字段说明 */
  description: string;
  /** 默认值 */
  defaultValue: number;
  /** 数值边界 */
  bound: Phase7SettingBound;
  /** 数值单位 */
  unit?: string;
}

/** 枚举字段构造入参 */
export interface EnumFieldInput {
  /** 所属分区 */
  section: Phase7SettingsField['section'];
  /** 分区内字段名 */
  name: string;
  /** 表单标签 */
  label: string;
  /** 字段说明 */
  description: string;
  /** 默认值 */
  defaultValue: string;
  /** 枚举选项 */
  options: NonNullable<Phase7SettingsField['options']>;
}

/** 构造布尔字段 */
export function booleanField(input: BooleanFieldInput): Phase7SettingsField {
  return {
    section: input.section,
    name: input.name,
    path: `${input.section}.${input.name}`,
    label: input.label,
    description: input.description,
    kind: 'boolean',
    defaultValue: input.defaultValue,
  };
}

/** 构造数值字段 */
export function numberField(input: NumberFieldInput): Phase7SettingsField {
  return {
    section: input.section,
    name: input.name,
    path: `${input.section}.${input.name}`,
    label: input.label,
    description: input.description,
    kind: 'number',
    defaultValue: input.defaultValue,
    bounds: input.bound,
    unit: input.unit,
  };
}

/** 构造枚举字段 */
export function enumField(input: EnumFieldInput): Phase7SettingsField {
  return {
    section: input.section,
    name: input.name,
    path: `${input.section}.${input.name}`,
    label: input.label,
    description: input.description,
    kind: 'enum',
    defaultValue: input.defaultValue,
    options: input.options,
  };
}
