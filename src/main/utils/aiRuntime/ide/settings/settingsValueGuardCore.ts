// info 设置值守卫：类型判定 + 归一化 + 校验（写入 / 加载 / 解析共用）
import type { SettingDefinition } from './settingsRegistryCore';

// info 期望类型文案（enum 列出允许值）
function expectedText(definition: SettingDefinition): string {
  if (definition.type === 'enum' && (definition.enumValues?.length ?? 0) > 0) {
    return `one of ${definition.enumValues?.join(', ')}`;
  }
  return `a ${definition.type}`;
}

// info 值摘要（日志/错误文案使用，避免直接拼接对象）
function describeValue(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

// info 异常文案
function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// info 判定值是否匹配声明类型（enum 未声明允许值时按字符串放行）
export function acceptsSettingValue(definition: SettingDefinition, value: unknown): boolean {
  switch (definition.type) {
    case 'boolean':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'string':
      return typeof value === 'string';
    case 'enum': {
      if (typeof value !== 'string') {
        return false;
      }
      const allowed = definition.enumValues ?? [];
      return allowed.length === 0 || allowed.includes(value);
    }
    case 'array':
      return Array.isArray(value);
    case 'record':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    default:
      return false;
  }
}

// info 统一错误（带设置 id，写入 / 加载日志可定位）
export function settingValueError(definition: SettingDefinition, reason: string): Error {
  return new Error(`Invalid value for ${definition.id}: ${reason}`);
}

// info 归一化 + 自定义校验 + 类型检查（返回可落盘值）
export function prepareSettingValue(definition: SettingDefinition, value: unknown): unknown {
  let normalized = value;
  if (definition.normalize) {
    try {
      normalized = definition.normalize(value);
    } catch (error) {
      throw settingValueError(definition, errorText(error));
    }
  }
  if (definition.validate) {
    try {
      definition.validate(normalized);
    } catch (error) {
      throw settingValueError(definition, errorText(error));
    }
  }
  if (!acceptsSettingValue(definition, normalized)) {
    throw settingValueError(
      definition,
      `expected ${expectedText(definition)}, got ${describeValue(normalized)}`,
    );
  }
  return normalized;
}

// info 准备结果（加载路径使用：失败不抛错，交调用方告警并跳过）
export type PreparedSettingValue =
  | { ok: true; value: unknown }
  | { ok: false; error: Error };

// info 安全准备（捕获归一化/校验/类型错误）
export function tryPrepareSettingValue(
  definition: SettingDefinition,
  value: unknown,
): PreparedSettingValue {
  try {
    return { ok: true, value: prepareSettingValue(definition, value) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}
