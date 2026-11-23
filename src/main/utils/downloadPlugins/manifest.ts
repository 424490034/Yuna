import { assertOperations } from './external/operationValidator';
import type {
  DownloadPluginCapabilityName,
  DownloadPluginConfig,
  DownloadPluginConfigField,
  DownloadPluginConfigValue,
  DownloadPluginHookName,
  DownloadPluginManifest,
} from './types';

/** 允许的钩子集合 */
const ALLOWED_HOOKS: ReadonlySet<DownloadPluginHookName> = new Set([
  'beforeCreate',
  'beforeFinalize',
  'afterComplete',
  'onError',
]);

/** 允许的能力集合 */
const ALLOWED_CAPABILITIES: ReadonlySet<DownloadPluginCapabilityName> = new Set([
  'log',
  'app',
  'i18n',
  'storage',
  'metadata',
  'notify',
  'http',
  'crypto',
  'ffmpeg',
  'fs.storage.read',
  'fs.storage.write',
  'secret.read',
  'secret.write',
]);

/** 插件标识格式 */
const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

/** 版本号格式 */
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

/**
 * 校验清单
 * @param manifest 插件清单
 */
export const assertValidManifest = (
  manifest: DownloadPluginManifest,
): void => {
  if (!PLUGIN_ID_PATTERN.test(manifest.id)) {
    throw new Error(`插件标识不合法：${manifest.id}`);
  }
  if (!VERSION_PATTERN.test(manifest.version)) {
    throw new Error(`插件版本不合法：${manifest.version}`);
  }
  if (!manifest.name.trim()) {
    throw new Error(`插件名称不能为空：${manifest.id}`);
  }
  manifest.hooks.forEach((hook) => {
    if (!ALLOWED_HOOKS.has(hook)) {
      throw new Error(`插件钩子不受支持：${hook}`);
    }
  });
  const required = new Set<string>();
  manifest.permissions.forEach((permission) => {
    if (!ALLOWED_CAPABILITIES.has(permission)) {
      throw new Error(`插件能力不受支持：${permission}`);
    }
    if (required.has(permission)) {
      throw new Error(`插件能力重复：${permission}`);
    }
    required.add(permission);
  });
  const optional = new Set<string>();
  (manifest.optionalPermissions ?? []).forEach((permission) => {
    if (!ALLOWED_CAPABILITIES.has(permission)) {
      throw new Error(`插件可选能力不受支持：${permission}`);
    }
    if (required.has(permission) || optional.has(permission)) {
      throw new Error(`插件可选能力重复或与必需能力冲突：${permission}`);
    }
    optional.add(permission);
  });
  const configKeys = new Set<string>();
  manifest.config.forEach((field) => {
    if (configKeys.has(field.key)) {
      throw new Error(`插件配置键重复：${field.key}`);
    }
    configKeys.add(field.key);
    assertValidField(field);
  });
  const commandIds = new Set(
    (manifest.commands ?? []).map((command) => command.id),
  );
  assertOperations(manifest.operations ?? [], commandIds);
};

/**
 * 校验配置字段
 * @param field 配置字段
 */
const assertValidField = (field: DownloadPluginConfigField): void => {
  if (!field.key.trim()) {
    throw new Error('插件配置键不能为空');
  }
  if (field.type === 'select' && !field.options?.length) {
    throw new Error(`下拉配置缺少选项：${field.key}`);
  }
  if (
    field.type === 'number' &&
    typeof field.defaultValue !== 'number'
  ) {
    throw new Error(`数值配置默认值不合法：${field.key}`);
  }
  if (
    field.type === 'boolean' &&
    typeof field.defaultValue !== 'boolean'
  ) {
    throw new Error(`开关配置默认值不合法：${field.key}`);
  }
};

/**
 * 按字段类型归一化配置值
 * @param field 配置字段
 * @param value 原始值
 * @returns 合法值，非法时返回 undefined
 */
const normalizeFieldValue = (
  field: DownloadPluginConfigField,
  value: unknown,
): DownloadPluginConfigValue | undefined => {
  if (field.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return undefined;
    }
    if (typeof field.min === 'number' && value < field.min) {
      return undefined;
    }
    if (typeof field.max === 'number' && value > field.max) {
      return undefined;
    }
    return value;
  }
  if (field.type === 'boolean') {
    return typeof value === 'boolean' ? value : undefined;
  }
  if (typeof value !== 'string') {
    return undefined;
  }
  if (value.includes('\0') || value.length > 64 * 1024) {
    return undefined;
  }
  if (field.type === 'select') {
    const allowed = field.options?.some((option) => option.value === value);
    return allowed ? value : undefined;
  }
  return value;
};

/**
 * 合并配置默认值
 * @param manifest 插件清单
 * @param config 已存储配置
 * @returns 完整配置
 */
export const mergeConfigDefaults = (
  manifest: DownloadPluginManifest,
  config: DownloadPluginConfig,
): DownloadPluginConfig => {
  const merged: DownloadPluginConfig = {};
  manifest.config.forEach((field) => {
    const stored = normalizeFieldValue(field, config[field.key]);
    merged[field.key] =
      stored === undefined ? field.defaultValue : stored;
  });
  return merged;
};

/**
 * 应用配置补丁
 * @param manifest 插件清单
 * @param current 当前配置
 * @param patch 配置补丁
 * @returns 合并后的配置
 */
export const applyConfigPatch = (
  manifest: DownloadPluginManifest,
  current: DownloadPluginConfig,
  patch: Record<string, unknown>,
): DownloadPluginConfig => {
  const fields = new Map(
    manifest.config.map((field) => [field.key, field] as const),
  );
  const next: DownloadPluginConfig = { ...current };
  Object.entries(patch).forEach(([key, value]) => {
    const field = fields.get(key);
    if (!field) {
      throw new Error(`未知配置项：${key}`);
    }
    const normalized = normalizeFieldValue(field, value);
    if (normalized === undefined) {
      throw new Error(`配置项取值不合法：${key}`);
    }
    next[key] = normalized;
  });
  return next;
};
