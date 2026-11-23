import semver from 'semver';
import { assertValidManifest } from '../manifest';
import type { DownloadPluginManifest } from '../types';
import { parseCommands } from './commandValidator';
import { parseExternalConfig } from './configValidator';
import { parseHostPermissions } from './hostPermissions';
import { parseOperations } from './operationValidator';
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
  'engines',
  'hostPermissions',
  'rules',
  'main',
  'commands',
  'operations',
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

/** 非 Yuna 引擎清单错误码 */
export const PLUGIN_ENGINE_UNSUPPORTED = 'PLUGIN_ENGINE_UNSUPPORTED';

/** 非 Yuna 引擎清单错误 */
export class PluginEngineUnsupportedError extends Error {
  /** 业务错误码 */
  readonly code = PLUGIN_ENGINE_UNSUPPORTED;

  /**
   * 创建非 Yuna 引擎清单错误
   * @param message 错误说明
   */
  constructor(message: string) {
    super(message);
    this.name = 'PluginEngineUnsupportedError';
  }
}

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

/** 解析引擎兼容约束 */
const parseEngines = (
  value: unknown,
): DownloadPluginManifest['engines'] => {
  if (value === undefined) {
    return undefined;
  }
  if (!isRecord(value)) {
    throw new Error('清单字段 engines 必须为对象');
  }
  Object.keys(value).forEach((key) => {
    if (key !== 'yuna') {
      throw new PluginEngineUnsupportedError(
        `插件仅支持 Yuna 自有生态：engines 不得声明 ${key}`,
      );
    }
  });
  if (!Object.prototype.hasOwnProperty.call(value, 'yuna')) {
    throw new PluginEngineUnsupportedError(
      '插件仅支持 Yuna 自有生态：engines 必须声明 yuna',
    );
  }
  const yuna = readString(value.yuna, 'engines.yuna', 128);
  if (!semver.validRange(yuna)) {
    throw new Error(`插件 engines.yuna 不是合法 semver 范围：${yuna}`);
  }
  return { yuna };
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
  const engines = parseEngines(value.engines);
  const hostPermissions = parseHostPermissions(value.hostPermissions);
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
  const commandIds = new Set(commands.map((command) => command.id));
  const operations = parseOperations(value.operations, commandIds);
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
    config: parseExternalConfig(value.config),
    apiVersion: 2,
    hostPermissions,
    rules,
    commands,
    operations,
  };
  if (engines) {
    manifest.engines = engines;
  }
  if (main) {
    manifest.main = main;
  }
  assertValidManifest(manifest);
  return manifest;
};
