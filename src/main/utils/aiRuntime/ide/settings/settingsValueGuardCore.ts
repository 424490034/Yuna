// info 设置值守卫：类型判定 + 归一化 + 校验（写入 / 加载 / 解析共用）
import type { SettingDefinition, SettingEnv } from './settingsRegistryCore';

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

// info 收集数组内不在封闭词表中的条目（未声明词表或非数组时为空）
export function collectUnknownArrayItems(
  definition: SettingDefinition,
  value: unknown,
): string[] {
  const items = definition.items;
  if (!items || !Array.isArray(value)) {
    return [];
  }
  const allowed = new Set(items.values);
  const unknown: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !allowed.has(entry)) {
      unknown.push(typeof entry === 'string' ? entry : describeValue(entry));
    }
  }
  return unknown;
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
      return Array.isArray(value) && collectUnknownArrayItems(definition, value).length === 0;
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
  // info 数组封闭词表优先报具体条目，避免只给出笼统类型错误
  const unknownItems = collectUnknownArrayItems(definition, normalized);
  if (unknownItems.length > 0) {
    const label = definition.items?.label ?? 'item';
    throw settingValueError(
      definition,
      `unknown ${label}s: ${unknownItems.join(', ')} (expected one of ${definition.items?.values.join(', ')})`,
    );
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

// info 解析环境变量文本（非法或空值返回 undefined，表示未设置）
function parseEnvText(definition: SettingDefinition, raw: string): unknown {
  const text = raw.trim();
  switch (definition.type) {
    case 'boolean': {
      if (text === '') {
        return undefined;
      }
      const lower = text.toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(lower)) {
        return true;
      }
      if (['false', '0', 'no', 'off'].includes(lower)) {
        return false;
      }
      return undefined;
    }
    case 'number': {
      if (text === '') {
        return undefined;
      }
      const parsed = Number(text);
      return Number.isFinite(parsed) ? parsed : undefined;
    }
    case 'enum':
    case 'string':
      return text === '' ? undefined : text;
    case 'array':
    case 'record': {
      if (text === '') {
        return undefined;
      }
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return undefined;
      }
    }
    default:
      return undefined;
  }
}

// info 归一化环境变量声明（字符串形式等价于仅声明名称）
export function normalizeSettingEnv(env: SettingDefinition['env']): SettingEnv | undefined {
  if (typeof env === 'string') {
    const name = env.trim();
    return name ? { name } : undefined;
  }
  if (!env || typeof env !== 'object') {
    return undefined;
  }
  const name = env.name.trim();
  return name ? { ...env, name } : undefined;
}

// info 读取设置项的环境变量覆盖值（未声明、未设置或解析失败均视为未命中）
export function readSettingEnvValue(
  definition: SettingDefinition,
  env: NodeJS.ProcessEnv = process.env,
): { hit: boolean; value?: unknown } {
  const declared = normalizeSettingEnv(definition.env);
  if (!declared) {
    return { hit: false };
  }
  const raw = env[declared.name];
  if (raw === undefined) {
    return { hit: false };
  }
  let parsed: unknown;
  try {
    parsed = declared.parse ? declared.parse(raw) : parseEnvText(definition, raw);
  } catch {
    return { hit: false };
  }
  if (parsed === undefined) {
    return { hit: false };
  }
  try {
    return { hit: true, value: prepareSettingValue(definition, parsed) };
  } catch {
    return { hit: false };
  }
}

// info 判断环境变量是否让位于更高优先级配置值（fallback 语义）
export function settingEnvYieldsToConfigured(
  definition: SettingDefinition,
  configured: unknown,
): boolean {
  const declared = normalizeSettingEnv(definition.env);
  if (!declared?.fallback || configured === undefined || configured === null) {
    return false;
  }
  if (declared.fallback === 'blank') {
    return typeof configured !== 'string' || configured.trim().length > 0;
  }
  return true;
}
