import semver from 'semver';
import { assertValidManifest } from '../manifest';
import type { DownloadPluginManifest } from '../types';
import { parseCommands } from './commandValidator';
import { parseRules } from './ruleValidator';
import { assertScriptEntryName } from './scriptEntry';

export { assertSafeRegex, describeRule } from './ruleValidator';

/** 外部插件清单允许字段 */
const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  'apiVersion',
  'id',
  'name',
  'version',
  'description',
  'author',
  'builtin',
  'enabled',
  'hooks',
  'permissions',
  'optionalPermissions',
  'config',
  'rules',
  'main',
  'commands',
]);

/** 外部插件允许钩子 */
const ALLOWED_HOOKS: ReadonlySet<string> = new Set([
  'beforeCreate',
  'beforeFinalize',
  'afterComplete',
  'onError',
]);

/** 外部插件允许能力 */
const ALLOWED_PERMISSIONS: ReadonlySet<string> = new Set([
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

/** 外部插件标识格式 */
const PLUGIN_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{2,63}$/;

/** 最大配置字段数量 */
const MAX_CONFIG_FIELDS = 24;

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取非空字符串 */
const readString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (typeof value !== 'string') {
    throw new Error(`清单字段 ${field} 必须为字符串`);
  }
  if (!value.trim()) {
    throw new Error(`清单字段 ${field} 不能为空`);
  }
  if (value.length > maxLength) {
    throw new Error(`清单字段 ${field} 超过长度限制`);
  }
  if (value.includes('\0')) {
    throw new Error(`清单字段 ${field} 包含非法字符`);
  }
  return value;
};

/** 读取可选字符串 */
const readOptionalString = (
  value: unknown,
  field: string,
  maxLength: number,
): string => {
  if (value === undefined) {
    return '';
  }
  return readString(value, field, maxLength);
};

/** 解析配置字段数组 */
const parseConfig = (value: unknown): DownloadPluginManifest['config'] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new Error('清单字段 config 必须为数组');
  }
  if (value.length > MAX_CONFIG_FIELDS) {
    throw new Error(`配置字段数量超过限制：${MAX_CONFIG_FIELDS}`);
  }
  value.forEach((field) => {
    if (!isRecord(field)) {
      throw new Error('配置字段必须为对象');
    }
    readString(field.key, 'config.key', 64);
    readString(field.label, 'config.label', 120);
    readOptionalString(field.description, 'config.description', 500);
    if (field.options !== undefined) {
      if (!Array.isArray(field.options) || field.options.length > 50) {
        throw new Error('配置选项数量不合法');
      }
    }
    const type = field.type;
    if (
      type !== 'string' &&
      type !== 'number' &&
      type !== 'boolean' &&
      type !== 'text' &&
      type !== 'select'
    ) {
      throw new Error(`配置字段类型不受支持：${String(type)}`);
    }
    if (
      (type === 'string' || type === 'text' || type === 'select') &&
      typeof field.defaultValue !== 'string'
    ) {
      throw new Error(`配置字段默认值不合法：${String(field.key)}`);
    }
    if (type === 'select') {
      const options = Array.isArray(field.options) ? field.options : [];
      if (
        !options.some(
          (option) =>
            isRecord(option) && option.value === field.defaultValue,
        )
      ) {
        throw new Error(`下拉默认值不在选项中：${String(field.key)}`);
      }
    }
  });
  return value as DownloadPluginManifest['config'];
};

/** 解析外部插件清单 */
export const parseExternalManifest = (
  value: unknown,
): DownloadPluginManifest => {
  if (!isRecord(value)) {
    throw new Error('plugin.json 必须为对象');
  }
  Object.keys(value).forEach((key) => {
    if (!ALLOWED_KEYS.has(key)) {
      throw new Error(`清单包含未知字段：${key}`);
    }
  });
  if (value.apiVersion !== 2) {
    throw new Error('外部插件 apiVersion 必须为 2');
  }
  if (value.builtin === true) {
    throw new Error('外部插件不能声明 builtin');
  }
  const id = readString(value.id, 'id', 64);
  if (!PLUGIN_ID_PATTERN.test(id)) {
    throw new Error(`插件标识不合法：${id}`);
  }
  if (id.startsWith('builtin.')) {
    throw new Error(`插件标识不能使用内置前缀：${id}`);
  }
  const version = readString(value.version, 'version', 64);
  if (!semver.valid(version)) {
    throw new Error(`插件版本不合法：${version}`);
  }
  const hooks = value.hooks;
  if (!Array.isArray(hooks) || hooks.length === 0) {
    throw new Error('外部插件必须声明至少一个钩子');
  }
  const hookSet = new Set<string>();
  hooks.forEach((hook) => {
    if (typeof hook !== 'string' || !ALLOWED_HOOKS.has(hook)) {
      throw new Error(`外部插件钩子不受支持：${String(hook)}`);
    }
    if (hookSet.has(hook)) {
      throw new Error(`外部插件钩子重复：${hook}`);
    }
    hookSet.add(hook);
  });
  const permissions = value.permissions ?? [];
  if (!Array.isArray(permissions)) {
    throw new Error('清单字段 permissions 必须为数组');
  }
  const permissionSet = new Set<string>();
  permissions.forEach((permission) => {
    if (
      typeof permission !== 'string' ||
      !ALLOWED_PERMISSIONS.has(permission)
    ) {
      throw new Error(`外部插件能力不受支持：${String(permission)}`);
    }
    if (permissionSet.has(permission)) {
      throw new Error(`外部插件能力重复：${permission}`);
    }
    permissionSet.add(permission);
  });
  const optionalPermissions = value.optionalPermissions ?? [];
  if (!Array.isArray(optionalPermissions)) {
    throw new Error('清单字段 optionalPermissions 必须为数组');
  }
  const optionalSet = new Set<string>();
  optionalPermissions.forEach((permission) => {
    if (
      typeof permission !== 'string' ||
      !ALLOWED_PERMISSIONS.has(permission)
    ) {
      throw new Error(`外部插件可选能力不受支持：${String(permission)}`);
    }
    if (permissionSet.has(permission) || optionalSet.has(permission)) {
      throw new Error(`外部插件可选能力重复或与必需能力冲突：${permission}`);
    }
    optionalSet.add(permission);
  });
  const main =
    value.main === undefined ? undefined : assertScriptEntryName(value.main);
  const rules = value.rules === undefined ? [] : parseRules(value.rules);
  const commands = parseCommands(value.commands);
  if (!main && rules.length > 0 && !hookSet.has('beforeCreate')) {
    throw new Error('声明式规则必须声明 beforeCreate 钩子');
  }
  const manifest: DownloadPluginManifest = {
    id,
    name: readString(value.name, 'name', 80),
    version,
    description: readOptionalString(value.description, 'description', 500),
    author: readOptionalString(value.author, 'author', 80),
    builtin: false,
    enabled: value.enabled !== false,
    hooks: [...hookSet] as DownloadPluginManifest['hooks'],
    permissions: [...permissionSet] as DownloadPluginManifest['permissions'],
    optionalPermissions: [
      ...optionalSet,
    ] as NonNullable<DownloadPluginManifest['optionalPermissions']>,
    config: parseConfig(value.config),
    apiVersion: 2,
    rules,
    commands,
  };
  if (main) {
    manifest.main = main;
  }
  assertValidManifest(manifest);
  return manifest;
};
