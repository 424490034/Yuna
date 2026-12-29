/**
 * 自动更新设置解析与启动策略（纯逻辑）：设置面板写入 autoUpdate 域，主进程按同一约定消费。
 */

/** 自动更新设置 */
export interface AutoUpdateSettings {
  /** 是否允许自动检查更新（启动检查 / 打开开关时的即时检查） */
  enabled: boolean;
  /** 是否允许差分下载 */
  allowDifferential: boolean;
}

/** 默认自动更新设置：未保存过设置时关闭自动检查，差分下载保持允许 */
export const DEFAULT_AUTO_UPDATE_SETTINGS: AutoUpdateSettings = {
  enabled: false,
  allowDifferential: true,
};

/** 自动更新设置结构版本：v2 起自动检查默认关闭，升级后旧开关只重置一次 */
export const AUTO_UPDATE_SETTINGS_VERSION = 2;

/** 检查更新读取的 GitHub 仓库（与打包配置中的发布仓库解耦） */
export const AUTO_UPDATE_GITHUB_REPO = {
  owner: '424490034',
  repo: 'Yuna',
} as const;

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 从 IDE 设置快照解析自动更新设置（仅显式 true 才开启自动检查；差分缺省允许） */
export function parseAutoUpdateSettings(snapshot: unknown): AutoUpdateSettings {
  if (!isRecord(snapshot)) {
    return { ...DEFAULT_AUTO_UPDATE_SETTINGS };
  }
  const autoUpdate = snapshot.autoUpdate;
  if (!isRecord(autoUpdate)) {
    return { ...DEFAULT_AUTO_UPDATE_SETTINGS };
  }
  return {
    enabled: autoUpdate.enabled === true,
    allowDifferential: autoUpdate.allowDifferential !== false,
  };
}

/** 判断设置快照是否已完成「自动检查默认关闭」一次性迁移 */
export function hasAutoUpdateDefaultOffMigration(snapshot: unknown): boolean {
  if (!isRecord(snapshot)) {
    return false;
  }
  const autoUpdate = snapshot.autoUpdate;
  return isRecord(autoUpdate) && autoUpdate.schemaVersion === AUTO_UPDATE_SETTINGS_VERSION;
}

/**
 * 生成「自动检查默认关闭」一次性迁移后的快照：保留其余设置，
 * 把自动检查开关强制置为关闭并写入结构版本；已完成迁移时返回 null。
 */
export function migrateAutoUpdateSnapshotToDefaultOff(
  snapshot: unknown,
): Record<string, unknown> | null {
  if (hasAutoUpdateDefaultOffMigration(snapshot)) {
    return null;
  }
  const base = isRecord(snapshot) ? snapshot : {};
  const autoUpdate = isRecord(base.autoUpdate) ? base.autoUpdate : {};
  return {
    ...base,
    autoUpdate: {
      ...autoUpdate,
      enabled: false,
      schemaVersion: AUTO_UPDATE_SETTINGS_VERSION,
    },
  };
}

/**
 * 读取设置前的一次性修正：旧快照仍显式开启自动检查时，立即重置为关闭并写入结构版本。
 * 其它快照原样返回 null（由更新器首次读取时统一写结构版本），避免仅读取设置就改写无关数据。
 */
export function resetLegacyAutoUpdateEnabled(snapshot: unknown): Record<string, unknown> | null {
  if (hasAutoUpdateDefaultOffMigration(snapshot) || !isRecord(snapshot)) {
    return null;
  }
  const autoUpdate = snapshot.autoUpdate;
  if (!isRecord(autoUpdate) || autoUpdate.enabled !== true) {
    return null;
  }
  return {
    ...snapshot,
    autoUpdate: {
      ...autoUpdate,
      enabled: false,
      schemaVersion: AUTO_UPDATE_SETTINGS_VERSION,
    },
  };
}

/** 是否应执行启动时自动检查（仅已打包环境且启用自动更新时执行） */
export function shouldRunStartupAutoCheck(input: {
  settings: AutoUpdateSettings;
  isPackaged: boolean;
}): boolean {
  return input.isPackaged && input.settings.enabled;
}

/** 将设置映射为 electron-updater 的差分禁用标记（关闭允许差分即禁用差分下载） */
export function resolveDisableDifferentialDownload(settings: AutoUpdateSettings): boolean {
  return !settings.allowDifferential;
}
