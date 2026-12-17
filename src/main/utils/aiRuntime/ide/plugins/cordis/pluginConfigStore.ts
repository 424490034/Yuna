/**
 * pluginConfigStore — cordis 插件配置的持久化与热更入口。
 *
 * 职责：
 *   1. 按安装目录持久化插件配置（electron-store 单键，按目录键索引）
 *   2. 读取插件导出的 Schemastery `Config`（模块级缓存，随激活写入）
 *   3. 对外提供「字段元数据 + 当前值」查询与「校验 → 保存 → 热更」写入
 *
 * 约束：
 *   - 校验失败时不写盘（返回错误列表，由面板展示）
 *   - 保存成功立即触发 Loader 配置更新，无需重启进程
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import Store from 'electron-store';

import { StoreStorageKey } from '../../../../../consts';
import { aiLogger } from '../../../../logger';
import { updatePluginConfig } from './cordisRuntime';
import { listActivationEntries } from './cordisActivationRegistry';
import { convertPluginManifest } from './pluginManifestConvert';
import { isEntryInsidePluginRoot, resolvePluginEntryModulePath } from '../pluginEntryResolve';
import {
  describePluginConfig,
  diffPluginConfig,
  redactSecrets,
  resolvePluginConfig,
  restoreRedactedSecrets,
  sanitizePersistedConfig,
  unwrapVolatileConfig,
  type RedactedSecret,
  type PluginConfigField,
} from './services/cordisConfigAdapter';

/** 插件配置映射（规范化安装目录 → 配置对象） */
type PluginConfigMap = Record<string, Record<string, unknown>>;

/** 配置存储（electron-store 单键） */
const configStore = new Store<Record<string, unknown>>({ name: 'ide-yuna-plugin-config' });

import { getSharedPluginState } from '../sharedPluginState';

/** 模块级 schema 缓存（安装目录 → 插件导出 schema；跨 chunk 共享单例） */
const schemaByInstallDir: Map<string, unknown> = getSharedPluginState(
  'pluginConfigStore.schemaByInstallDir',
  () => new Map<string, unknown>(),
);

/** 规范化安装目录键 */
function configKey(installDir: string): string {
  return path.resolve(installDir);
}

/**
 * 读取全部插件配置映射
 *
 * @returns 配置映射（缺失时为空对象）
 */
function readConfigMap(): PluginConfigMap {
  const raw = configStore.get(StoreStorageKey.IdeYunaPluginConfig);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as PluginConfigMap;
}

/**
 * 写回全部插件配置映射
 *
 * @param map 配置映射
 */
function writeConfigMap(map: PluginConfigMap): void {
  configStore.set(StoreStorageKey.IdeYunaPluginConfig, map as unknown as Record<string, unknown>);
}

/**
 * 读取插件持久化配置（未保存过返回空对象）
 *
 * @param installDir 插件安装目录
 * @returns 配置对象
 */
export function readPluginConfig(installDir: string): Record<string, unknown> {
  const map = readConfigMap();
  const value = map[configKey(installDir)];
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/**
 * 登记插件导出的配置 schema（激活时写入，供配置面板读取）
 *
 * @param installDir 插件安装目录
 * @param schema 插件导出的 Schemastery schema（可为 undefined）
 */
export function registerPluginConfigSchema(installDir: string, schema: unknown): void {
  const key = configKey(installDir);
  if (schema) {
    schemaByInstallDir.set(key, schema);
  } else {
    schemaByInstallDir.delete(key);
  }
}

/**
 * 外观判定：是否为可调用的 Schemastery schema 实例
 *
 * @param value 候选值
 * @returns 是否可作为配置 schema 使用
 */
export function isConfigSchema(value: unknown): boolean {
  return typeof value === 'function' && typeof (value as { dict?: unknown }).dict === 'object';
}

/**
 * 尝试从插件磁盘入口模块读取 Config schema（插件未启用时也能配置）
 *
 * 必须使用 ESM 动态 import：Node 24 的 `require(ESM)` 会把模块留在「已 require」
 * 状态，Loader 之后真正 import 同一模块会抛 “module imported again after being
 * required. Status = 0”，表现为插件永久无法激活（拖入依赖 schema 的配置面板
 * 读取即触发）。
 *
 * @param installDir 插件安装目录
 * @returns schema；无法读取时 undefined
 */
async function loadSchemaFromDisk(installDir: string): Promise<unknown> {
  let converted: ReturnType<typeof convertPluginManifest>;
  try {
    converted = convertPluginManifest(installDir);
  } catch {
    return undefined;
  }
  if (converted.format !== 'dsh-bundle' || !converted.entryModule) {
    return undefined;
  }
  const entryPath = resolvePluginEntryModulePath(installDir, converted.entryModule);
  if (!entryPath) {
    return undefined;
  }
  if (!isEntryInsidePluginRoot(installDir, entryPath)) {
    return undefined;
  }
  try {
    const mod = (await import(/* @vite-ignore */ pathToFileURL(entryPath).href)) as {
      Config?: unknown;
      default?: { Config?: unknown };
    };
    const schema = mod?.Config ?? mod?.default?.Config;
    return isConfigSchema(schema) ? schema : undefined;
  } catch {
    return undefined;
  }
}

/**
 * 读取插件 schema（内存登记优先，缺失时尝试从磁盘入口模块读取）
 *
 * @param installDir 插件安装目录
 * @returns schema；两者都不可用时 undefined
 */
async function resolveSchema(installDir: string): Promise<Parameters<typeof resolvePluginConfig>[0]> {
  const key = configKey(installDir);
  const registered = schemaByInstallDir.get(key) as Parameters<typeof resolvePluginConfig>[0];
  if (registered) {
    return registered;
  }
  const fromDisk = await loadSchemaFromDisk(installDir);
  if (fromDisk) {
    schemaByInstallDir.set(key, fromDisk);
    return fromDisk as Parameters<typeof resolvePluginConfig>[0];
  }
  return undefined;
}

/**
 * 读取配置面板数据（字段元数据 + 已保存值 + 默认值合并结果）
 *
 * @param installDir 插件安装目录
 * @returns 面板数据
 */
export async function getPluginConfigPanel(installDir: string): Promise<{
  fields: PluginConfigField[];
  values: Record<string, unknown>;
  errors: string[];
  secrets: RedactedSecret[];
}> {
  // info 插件未激活时回落到磁盘模块读取，保证「先配置再启用」可用
  const schema = await resolveSchema(installDir);
  // info 先剔除历史脏值（活引用被序列化成的 `{}`），否则整包校验恒失败、面板永久不可写
  const saved = sanitizePersistedConfig(schema, readPluginConfig(installDir));
  const resolution = resolvePluginConfig(schema, saved);
  const redacted = redactSecrets(schema, resolution.config);
  return {
    fields: describePluginConfig(schema),
    values:
      redacted.value && typeof redacted.value === 'object' && !Array.isArray(redacted.value)
        ? (redacted.value as Record<string, unknown>)
        : resolution.config,
    errors: resolution.errors,
    secrets: redacted.secrets,
  };
}

/**
 * 保存插件配置并热更（校验通过才落盘与下发）
 *
 * @param installDir 插件安装目录
 * @param rawConfig 表单提交的配置
 * @returns 保存结果（失败含错误列表）
 */
export async function savePluginConfig(
  installDir: string,
  rawConfig: unknown,
): Promise<{ ok: boolean; errors: string[]; config: Record<string, unknown> }> {
  const key = configKey(installDir);
  const schema = await resolveSchema(installDir);
  // info 存量脏值先剔除；再把提交中未重述的既有 secret 补回，避免脱敏表单保存时把密钥清空
  const previous = sanitizePersistedConfig(schema, readPluginConfig(installDir));
  const incoming: Record<string, unknown> =
    rawConfig && typeof rawConfig === 'object' && !Array.isArray(rawConfig)
      ? { ...(rawConfig as Record<string, unknown>) }
      : {};
  const merged = restoreRedactedSecrets(schema, previous, incoming);
  const resolution = resolvePluginConfig(schema, merged);
  if (resolution.errors.length > 0) {
    return {
      ok: false,
      errors: resolution.errors,
      config: redactSecrets(schema, resolution.config).value as Record<string, unknown>,
    };
  }
  const change = diffPluginConfig(previous, resolution.config);
  const map = readConfigMap();
  map[key] = resolution.config;
  writeConfigMap(map);
  // info 内容未变化时不下发，避免无谓的插件重挂
  if (!change.changed) {
    return { ok: true, errors: [], config: redactSecrets(schema, resolution.config).value as Record<string, unknown> };
  }
  try {
    // info 热更对象 id 以激活记录为准（entry id 由激活链路按包名/作用域派生；未激活时无热更对象）
    const activeId = listActivationEntries().find(
      (record) => path.resolve(record.installDir) === path.resolve(installDir),
    )?.pluginId;
    if (activeId) {
      await updatePluginConfig(activeId, resolution.config);
    } else {
      aiLogger.info(`[ide-plugin] 配置保存后无激活记录，跳过热更 ${installDir}`);
    }
  } catch (error) {
    // info 热更失败不回收已保存配置：下次激活按新配置加载
    aiLogger.warn(
      `[ide-plugin] 配置热更失败 ${installDir}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return {
    ok: true,
    errors: [],
    config: redactSecrets(schema, resolution.config).value as Record<string, unknown>,
  };
}

/**
 * 直接持久化插件配置（不经 schema 校验与热更；settings 桥的热更由 loader 完成）
 *
 * @param installDir 插件安装目录
 * @param config 配置对象
 */
export function persistPluginConfig(installDir: string, config: Record<string, unknown>): void {
  const key = configKey(installDir);
  const map = readConfigMap();
  // info 只落盘普通值：volatile 活引用（{ get() }）经 JSON 序列化会变成 `{}`，
  //      下次激活读到的就是空对象（表现为配置永不生效）
  map[key] = unwrapVolatileConfig(config) as Record<string, unknown>;
  writeConfigMap(map);
}

/**
 * 清理插件配置与 schema 缓存（卸载插件时调用）
 *
 * @param installDir 插件安装目录
 */
export function clearPluginConfig(installDir: string): void {
  const key = configKey(installDir);
  schemaByInstallDir.delete(key);
  const map = readConfigMap();
  if (map[key]) {
    delete map[key];
    writeConfigMap(map);
  }
}
