/**
 * 自动更新设置纯逻辑测试：解析、默认值、启动检查条件与差分开关映射。
 */
import {
  AUTO_UPDATE_SETTINGS_VERSION,
  DEFAULT_AUTO_UPDATE_SETTINGS,
  hasAutoUpdateDefaultOffMigration,
  migrateAutoUpdateSnapshotToDefaultOff,
  parseAutoUpdateSettings,
  resetLegacyAutoUpdateEnabled,
  resolveDisableDifferentialDownload,
  shouldRunStartupAutoCheck,
} from '../autoUpdateSettingsCore';

describe('autoUpdateSettingsCore', () => {
  it('未保存过设置时自动检查默认关闭、差分下载默认允许', () => {
    expect(DEFAULT_AUTO_UPDATE_SETTINGS).toEqual({ enabled: false, allowDifferential: true });
  });

  it('缺少 autoUpdate 域时回落默认设置', () => {
    expect(parseAutoUpdateSettings(undefined)).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings(null)).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings({})).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings({ autoUpdate: 'invalid' })).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
    expect(parseAutoUpdateSettings([])).toEqual(DEFAULT_AUTO_UPDATE_SETTINGS);
  });

  it('仅显式 true 才开启自动检查，仅显式 false 才关闭差分', () => {
    expect(parseAutoUpdateSettings({ autoUpdate: { enabled: false } })).toEqual({
      enabled: false,
      allowDifferential: true,
    });
    expect(parseAutoUpdateSettings({ autoUpdate: { allowDifferential: false } })).toEqual({
      enabled: false,
      allowDifferential: false,
    });
    expect(parseAutoUpdateSettings({ autoUpdate: { enabled: false, allowDifferential: false } })).toEqual({
      enabled: false,
      allowDifferential: false,
    });
    expect(parseAutoUpdateSettings({ autoUpdate: { enabled: 'false', allowDifferential: 0 } })).toEqual({
      enabled: false,
      allowDifferential: true,
    });
    expect(parseAutoUpdateSettings({ autoUpdate: { enabled: true } })).toEqual({
      enabled: true,
      allowDifferential: true,
    });
  });

  it('旧快照迁移：强制关闭开关并写入结构版本，其余设置保留', () => {
    const migrated = migrateAutoUpdateSnapshotToDefaultOff({
      language: 'zh-CN',
      autoUpdate: { enabled: true, allowDifferential: false },
    });
    expect(migrated).toEqual({
      language: 'zh-CN',
      autoUpdate: {
        enabled: false,
        allowDifferential: false,
        schemaVersion: AUTO_UPDATE_SETTINGS_VERSION,
      },
    });
    expect(migrated && hasAutoUpdateDefaultOffMigration(migrated)).toBe(true);
    expect(hasAutoUpdateDefaultOffMigration({ autoUpdate: { enabled: true } })).toBe(false);
    expect(hasAutoUpdateDefaultOffMigration(undefined)).toBe(false);
  });

  it('没有旧设置也写入迁移标记；已完成迁移后不再返回新快照', () => {
    const migrated = migrateAutoUpdateSnapshotToDefaultOff(undefined);
    expect(migrated).toEqual({
      autoUpdate: { enabled: false, schemaVersion: AUTO_UPDATE_SETTINGS_VERSION },
    });
    expect(migrateAutoUpdateSnapshotToDefaultOff(migrated)).toBeNull();
    expect(migrateAutoUpdateSnapshotToDefaultOff({ autoUpdate: { schemaVersion: 1 } })).not.toBeNull();
  });

  it('读取设置前只重置旧版显式开启的快照，未开启或已迁移的快照不动', () => {
    expect(
      resetLegacyAutoUpdateEnabled({ autoUpdate: { enabled: true, allowDifferential: false } }),
    ).toEqual({
      autoUpdate: { enabled: false, allowDifferential: false, schemaVersion: AUTO_UPDATE_SETTINGS_VERSION },
    });
    expect(resetLegacyAutoUpdateEnabled({ autoUpdate: { enabled: false } })).toBeNull();
    expect(resetLegacyAutoUpdateEnabled({})).toBeNull();
    expect(resetLegacyAutoUpdateEnabled(undefined)).toBeNull();
    expect(
      resetLegacyAutoUpdateEnabled({ autoUpdate: { enabled: true, schemaVersion: AUTO_UPDATE_SETTINGS_VERSION } }),
    ).toBeNull();
  });

  it('启动自动检查仅已打包且启用时执行', () => {
    expect(
      shouldRunStartupAutoCheck({ settings: { enabled: true, allowDifferential: true }, isPackaged: true }),
    ).toBe(true);
    expect(
      shouldRunStartupAutoCheck({ settings: { enabled: false, allowDifferential: true }, isPackaged: true }),
    ).toBe(false);
    expect(
      shouldRunStartupAutoCheck({ settings: { enabled: true, allowDifferential: true }, isPackaged: false }),
    ).toBe(false);
  });

  it('关闭允许差分映射为禁用差分下载', () => {
    expect(resolveDisableDifferentialDownload({ enabled: true, allowDifferential: false })).toBe(true);
    expect(resolveDisableDifferentialDownload({ enabled: true, allowDifferential: true })).toBe(false);
  });
});
