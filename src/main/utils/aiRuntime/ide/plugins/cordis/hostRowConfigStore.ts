/**
 * hostRowConfigStore — 宿主组合行配置的默认值、校验与持久化入口。
 *
 * 官方组合行（如 ui-cua 开关与偏好）由宿主 overlay 追加，没有插件安装目录，
 * 不能走插件安装目录键的配置存储。本模块按行 id 持久化配置：
 *   - 默认值：官方 schema 缺省值（ui-cua 四项开关默认关闭/拦截）
 *   - 读取：默认值合并持久化值（非法历史值回落默认值）
 *   - 保存：逐字段类型校验通过后落盘，并返回普通值（不含 volatile 活引用）
 */
import Store from 'electron-store';

import { StoreStorageKey } from '../../../../../consts';
import { getIdeYunaSettingsStore } from '../../chat/ideYunaSettingsStore';
import { unwrapVolatileConfig } from './services/cordisConfigAdapter';

/** 宿主行配置映射（行 id → 普通值配置对象） */
type HostRowConfigMap = Record<string, Record<string, unknown>>;

/** 一次性迁移标记映射（迁移 id → 是否已完成） */
type HostRowMigrationMap = Record<string, boolean>;

/** 旧电脑操作开关迁移标记 id（只执行一次，避免用户关闭 CUA 后被旧键反复开启） */
const LEGACY_COMPUTER_ENABLED_MIGRATION_ID = 'computerEnabled-to-ui-cua';

/** 宿主行缺省配置表（与官方行 schema 的 default 保持一致） */
const HOST_ROW_CONFIG_DEFAULTS: Readonly<Record<string, Readonly<Record<string, unknown>>>> = {
  'ui-cua': {
    enabled: false,
    blockSystemInput: true,
    blockPreview: false,
    blockAnimations: false,
  },
};

/** 宿主行配置存储（electron-store 独立键） */
const hostRowStore = new Store<Record<string, unknown>>({ name: 'ide-yuna-host-row-config' });

/** 读取全部宿主行配置映射（非对象回落空映射） */
function readHostRowConfigMap(): HostRowConfigMap {
  const raw = hostRowStore.get(StoreStorageKey.IdeYunaHostRowConfig);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as HostRowConfigMap;
}

/** 写回全部宿主行配置映射 */
function writeHostRowConfigMap(map: HostRowConfigMap): void {
  hostRowStore.set(StoreStorageKey.IdeYunaHostRowConfig, map as unknown as Record<string, unknown>);
}

/** 读取一次性迁移标记映射（非对象回落空映射） */
function readMigrationMap(): HostRowMigrationMap {
  const raw = hostRowStore.get(StoreStorageKey.IdeYunaHostRowConfigMigrations);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as HostRowMigrationMap;
}

/** 写回一次性迁移标记映射 */
function writeMigrationMap(map: HostRowMigrationMap): void {
  hostRowStore.set(
    StoreStorageKey.IdeYunaHostRowConfigMigrations,
    map as unknown as Record<string, unknown>,
  );
}

/** 读取旧版设置存储中的 capabilities.computerEnabled 原始值（缺失或非法返回 false） */
function readLegacyComputerEnabledSetting(): boolean {
  try {
    const snapshot = getIdeYunaSettingsStore().get(StoreStorageKey.IdeYunaSettingsStore) as
      | Record<string, unknown>
      | undefined;
    if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
      return false;
    }
    const capabilities = snapshot.capabilities;
    if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) {
      return false;
    }
    return (capabilities as Record<string, unknown>).computerEnabled === true;
  } catch {
    return false;
  }
}

/**
 * 一次性迁移旧版「电脑操作」开关到 CUA 开关。
 * - 旧值 true：把 ui-cua.enabled 只升不降地置为 true（已有 ui-cua 配置也强制开启）
 * - 旧值 false 或缺省：不写入 ui-cua，保持默认关闭
 * - 无论是否命中都写入迁移标记，保证幂等且用户关闭 CUA 后不会被旧键重新开启
 * - 旧键保留在设置存储中不再读取
 */
export function runLegacyComputerEnabledMigration(): boolean {
  const migrations = readMigrationMap();
  if (migrations[LEGACY_COMPUTER_ENABLED_MIGRATION_ID] === true) {
    return false;
  }
  let upgraded = false;
  if (readLegacyComputerEnabledSetting()) {
    const map = readHostRowConfigMap();
    const resolved = resolveHostRowConfig('ui-cua', map['ui-cua']);
    if (resolved.values.enabled !== true) {
      resolved.values.enabled = true;
      map['ui-cua'] = resolved.values;
      writeHostRowConfigMap(map);
      upgraded = true;
    }
  }
  migrations[LEGACY_COMPUTER_ENABLED_MIGRATION_ID] = true;
  writeMigrationMap(migrations);
  return upgraded;
}

/**
 * 判定行 id 是否为已登记的宿主配置行
 *
 * @param rowId 行 id
 * @returns 是否已登记
 */
export function isKnownHostRowConfig(rowId: string): boolean {
  return typeof rowId === 'string' && Object.hasOwn(HOST_ROW_CONFIG_DEFAULTS, rowId);
}

/**
 * 读取某宿主行的默认值（未知行返回 undefined）
 *
 * @param rowId 行 id
 * @returns 默认值副本；未知行为 undefined
 */
export function getHostRowConfigDefaults(rowId: string): Record<string, unknown> | undefined {
  if (!isKnownHostRowConfig(rowId)) {
    return undefined;
  }
  return { ...HOST_ROW_CONFIG_DEFAULTS[rowId] };
}

/**
 * 校验并归一宿主行配置（默认值合并输入；仅接受与默认值同类型的字段）
 *
 * @param rowId 行 id
 * @param raw 原始配置（可能是持久化值或表单提交值）
 * @returns 归一结果与校验错误列表
 */
export function resolveHostRowConfig(
  rowId: string,
  raw: unknown,
): { values: Record<string, unknown>; errors: string[] } {
  const defaults = getHostRowConfigDefaults(rowId);
  if (!defaults) {
    return { values: {}, errors: ['unknown-host-row'] };
  }
  const values: Record<string, unknown> = { ...defaults };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { values, errors: [] };
  }
  const errors: string[] = [];
  const source = raw as Record<string, unknown>;
  for (const key of Object.keys(defaults)) {
    if (!Object.hasOwn(source, key)) {
      continue;
    }
    const expected = defaults[key];
    const candidate = source[key];
    if (typeof expected === 'boolean') {
      if (typeof candidate === 'boolean') {
        values[key] = candidate;
      } else {
        errors.push(`invalid ${key}: expected boolean`);
      }
    } else if (candidate !== undefined) {
      values[key] = candidate;
    }
  }
  return { values, errors };
}

/**
 * 读取宿主行当前生效配置（默认值合并持久化值；非法持久化值回落默认值）
 *
 * @param rowId 行 id
 * @returns 生效配置；未知行返回 undefined
 */
export function readHostRowConfig(rowId: string): Record<string, unknown> | undefined {
  if (!isKnownHostRowConfig(rowId)) {
    return undefined;
  }
  runLegacyComputerEnabledMigration();
  const persisted = readHostRowConfigMap()[rowId];
  const resolved = resolveHostRowConfig(rowId, persisted);
  return resolved.values;
}

/**
 * 直接持久化宿主行配置（不经表单校验；供 configEditor 编辑链路写盘）
 *
 * @param rowId 行 id
 * @param config 配置对象（可含 volatile 活引用，落盘前展开）
 * @returns 是否写入（未知行 false）
 */
export function persistHostRowConfig(rowId: string, config: unknown): boolean {
  if (!isKnownHostRowConfig(rowId)) {
    return false;
  }
  runLegacyComputerEnabledMigration();
  const unwrapped = unwrapVolatileConfig(config);
  const resolved = resolveHostRowConfig(rowId, unwrapped);
  const map = readHostRowConfigMap();
  map[rowId] = resolved.values;
  writeHostRowConfigMap(map);
  return true;
}

/**
 * 保存宿主行配置（校验通过才落盘；返回归一后的普通值）
 *
 * @param rowId 行 id
 * @param raw 表单提交配置
 * @returns 保存结果
 */
export function saveHostRowConfig(
  rowId: string,
  raw: unknown,
): { ok: boolean; values: Record<string, unknown>; errors: string[] } {
  if (!isKnownHostRowConfig(rowId)) {
    return { ok: false, values: {}, errors: ['unknown-host-row'] };
  }
  runLegacyComputerEnabledMigration();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, values: readHostRowConfig(rowId) ?? {}, errors: ['invalid-config'] };
  }
  const resolved = resolveHostRowConfig(rowId, raw);
  if (resolved.errors.length > 0) {
    return { ok: false, values: resolved.values, errors: resolved.errors };
  }
  const map = readHostRowConfigMap();
  map[rowId] = resolved.values;
  writeHostRowConfigMap(map);
  return { ok: true, values: resolved.values, errors: [] };
}

/**
 * 读取宿主行配置面板数据（字段说明 + 生效值；供渲染层 configForms 桥使用）
 *
 * @param rowId 行 id
 * @returns 面板数据；未知行返回 undefined
 */
export function getHostRowConfigPanel(rowId: string): {
  values: Record<string, unknown>;
  fields: Array<{ key: string; type: 'boolean'; title: string }>;
  errors: string[];
} | undefined {
  const defaults = getHostRowConfigDefaults(rowId);
  if (!defaults) {
    return undefined;
  }
  runLegacyComputerEnabledMigration();
  const values = readHostRowConfig(rowId) ?? defaults;
  const fields = Object.keys(defaults).map((key) => ({
    key,
    type: 'boolean' as const,
    title: key,
  }));
  return { values, fields, errors: [] };
}

/** 测试用：清空持久化内容与迁移标记 */
export function resetHostRowConfigForTest(): void {
  hostRowStore.set(StoreStorageKey.IdeYunaHostRowConfig, {});
  hostRowStore.set(StoreStorageKey.IdeYunaHostRowConfigMigrations, {});
}
