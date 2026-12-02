/**
 * cordisConfigAdapter — 插件配置的 Schemastery 链（校验 / 默认值 / 表单元数据）。
 *
 * 职责：
 *   1. resolvePluginConfig：用插件导出的 Config schema 校验原始配置，合并默认值
 *   2. describePluginConfig：把 schema 投影为表单字段元数据（key/type/title/default/description）
 *   3. diffPluginConfig：对比新旧配置，供热更链路判定是否需要重挂插件
 *
 * 约束：schema 缺失时按"无配置"处理（空对象 + 无错误），不伪造默认值。
 */
import type Schema from '@deepseek-ai/schemastery';

/** 表单字段类型（渲染层据此选控件） */
export type PluginConfigFieldType =
  | 'boolean'
  | 'string'
  | 'number'
  | 'enum'
  | 'array'
  | 'object'
  | 'unknown';

/** 表单字段元数据 */
export interface PluginConfigField {
  /** 字段键 */
  key: string;
  /** 控件类型 */
  type: PluginConfigFieldType;
  /** 展示标题（缺省用 key） */
  title: string;
  /** 默认值 */
  defaultValue?: unknown;
  /** 描述文案 */
  description?: string;
  /** 是否必填 */
  required: boolean;
  /** enum 候选值 */
  enumValues?: unknown[];
  /** 数值下限 */
  min?: number;
  /** 数值上限 */
  max?: number;
}

/** 配置解析结果 */
export interface PluginConfigResolution {
  /** 校验并合并默认值后的配置 */
  config: Record<string, unknown>;
  /** 校验错误（为空表示成功） */
  errors: string[];
}

/** 配置变更判定结果 */
export interface PluginConfigChange {
  /** 是否发生变化 */
  changed: boolean;
  /** 变化字段键 */
  changedKeys: string[];
}

/** 可能为 undefined 的 schema 类型 */
type OptionalSchema = Schema | undefined;

/**
 * 归一配置原始值（非对象按空对象处理）
 *
 * @param raw 原始配置
 * @returns 对象形态配置
 */
function normalizeRawConfig(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return { ...(raw as Record<string, unknown>) };
}

/**
 * 校验并合并默认值
 *
 * @param schema 插件导出的 Schemastery schema（可为空）
 * @param rawConfig 原始配置
 * @returns 解析结果（成功含默认值合并后的配置）
 */
export function resolvePluginConfig(
  schema: OptionalSchema,
  rawConfig: unknown,
): PluginConfigResolution {
  const raw = normalizeRawConfig(rawConfig);
  if (!schema) {
    return { config: raw, errors: [] };
  }
  try {
    const resolved = schema(raw);
    const config =
      resolved && typeof resolved === 'object' && !Array.isArray(resolved)
        ? (resolved as Record<string, unknown>)
        : raw;
    return { config, errors: [] };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { config: raw, errors: [message] };
  }
}

/**
 * 把 schema 节点类型归一为表单字段类型
 *
 * @param schema schema 节点
 * @returns 表单字段类型
 */
function toFieldType(schema: Schema): PluginConfigFieldType {
  const type = typeof schema.type === 'string' ? schema.type : '';
  switch (type) {
    case 'boolean':
    case 'string':
      return type;
    case 'number':
    case 'natural':
    case 'percent':
      return 'number';
    case 'array':
    case 'tuple':
      return 'array';
    case 'object':
    case 'dict':
    case 'intersect':
      return 'object';
    case 'union':
      // info 单值 union 视为枚举（DSH 插件常用 union 表达 enum）
      return schema.list && schema.list.length > 1 ? 'enum' : 'unknown';
    case 'const':
      return 'enum';
    default:
      return 'unknown';
  }
}

/**
 * 提取 enum 候选值（union 的各分支 const 值）
 *
 * @param schema schema 节点
 * @returns 候选值数组（无则 undefined）
 */
function extractEnumValues(schema: Schema): unknown[] | undefined {
  if (schema.type === 'const') {
    return [schema.value];
  }
  if (schema.type !== 'union' || !Array.isArray(schema.list)) {
    return undefined;
  }
  const values: unknown[] = [];
  for (const branch of schema.list) {
    if (branch.type === 'const') {
      values.push(branch.value);
    }
  }
  return values.length > 0 ? values : undefined;
}

/**
 * 提取默认值（schema.meta.default）
 *
 * @param schema schema 节点
 * @returns 默认值
 */
function extractDefault(schema: Schema): unknown {
  const meta = schema.meta as { default?: unknown } | undefined;
  return meta?.default;
}

/**
 * 投影 schema 为表单字段元数据
 *
 * @param schema 插件导出的 Schemastery schema（可为空）
 * @returns 字段元数据数组（无 schema 时为空）
 */
export function describePluginConfig(schema: OptionalSchema): PluginConfigField[] {
  // info Schemastery 的 schema 实例是可调用函数，不能用 typeof === 'object' 判定
  if (!schema) {
    return [];
  }
  const dict = schema.dict;
  if (!dict || typeof dict !== 'object') {
    return [];
  }
  const fields: PluginConfigField[] = [];
  for (const [key, rawChild] of Object.entries(dict)) {
    // info schemastery 3.20 的 dict 值类型放宽为 unknown，这里按 schema 形状收窄
    const child = rawChild as Schema;
    // info hidden 字段不进入表单
    if ((child.meta as { hidden?: boolean } | undefined)?.hidden) {
      continue;
    }
    const meta = (child.meta ?? {}) as {
      description?: string;
      required?: boolean;
      min?: number;
      max?: number;
    };
    const type = toFieldType(child);
    const enumValues = type === 'enum' ? extractEnumValues(child) : undefined;
    const description =
      typeof meta.description === 'string' ? meta.description : undefined;
    fields.push({
      key,
      type,
      title: key,
      ...(extractDefault(child) !== undefined ? { defaultValue: extractDefault(child) } : {}),
      ...(description ? { description } : {}),
      required: meta.required === true || (extractDefault(child) === undefined && meta.required !== false),
      ...(enumValues ? { enumValues } : {}),
      ...(typeof meta.min === 'number' ? { min: meta.min } : {}),
      ...(typeof meta.max === 'number' ? { max: meta.max } : {}),
    });
  }
  return fields;
}

/**
 * 对比两份配置（浅比较，键集合并后逐键比 value）
 *
 * @param previous 旧配置
 * @param next 新配置
 * @returns 变更判定
 */
export function diffPluginConfig(previous: unknown, next: unknown): PluginConfigChange {
  const before = normalizeRawConfig(previous);
  const after = normalizeRawConfig(next);
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const changedKeys: string[] = [];
  for (const key of keys) {
    if (!Object.is(before[key], after[key])) {
      changedKeys.push(key);
    }
  }
  return { changed: changedKeys.length > 0, changedKeys: changedKeys.sort() };
}
