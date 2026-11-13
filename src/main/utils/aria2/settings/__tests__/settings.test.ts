import {
  Aria2SettingsService,
  CURRENT_ARIA2_SETTINGS_VERSION,
  migrateAria2Settings,
  normalizeGeoIpSettings,
  normalizeNatSettings,
} from '..';

/** 内存设置存储 */
class MemoryStore {
  /** 数据 */
  data: Record<string, unknown> = {};

  /** 读取 */
  getUserConfig(key: string, defaultValue?: unknown): unknown {
    return key in this.data ? this.data[key] : defaultValue;
  }

  /** 写入 */
  setUserConfig(key: string, value: unknown): void {
    this.data[key] = value;
  }
}

describe('Aria2 设置域迁移与校验', () => {
  it('把旧版 enable-upnp/peer-geo-enable 投影到新域', () => {
    const migrated = migrateAria2Settings({
      nat: { enabled: true },
      geoip: { enabled: false },
      'enable-upnp': false,
      'peer-geo-enable': true,
    });
    expect(migrated.version).toBe(CURRENT_ARIA2_SETTINGS_VERSION);
    expect(migrated.nat.enabled).toBe(false);
    expect(migrated.geoip.enabled).toBe(true);
    expect(migrated.nat.stunServers.length).toBeGreaterThan(0);
  });

  it('非法 NAT 值回退默认值并过滤非法 STUN', () => {
    const nat = normalizeNatSettings({
      mappingTtl: 10,
      stunServers: ['bad', 'stun.example.com:3478', 'host:70000'],
      diagnosticIntervalSec: 1,
      preferredProtocol: 'unknown',
    });
    expect(nat.mappingTtl).toBe(1200);
    expect(nat.stunServers).toEqual(['stun.example.com:3478']);
    expect(nat.diagnosticIntervalSec).toBe(3600);
    expect(nat.preferredProtocol).toBe('auto');
  });

  it('非法自定义 GeoIP 地址会被清空', () => {
    const geoip = normalizeGeoIpSettings({
      source: 'custom',
      customUrl: 'ftp://example.com/db.csv',
      autoUpdateIntervalDays: 999,
    });
    expect(geoip.customUrl).toBe('');
    expect(geoip.autoUpdateIntervalDays).toBe(7);
  });

  it('保存合法补丁并同步旧版扁平键', () => {
    const store = new MemoryStore();
    const service = new Aria2SettingsService(store);
    const result = service.save({
      nat: { enabled: false, mappingTtl: 1800 },
      geoip: { enabled: true },
    });
    expect(result.ok).toBe(true);
    expect(store.data['enable-upnp']).toBe(false);
    expect(store.data['peer-geo-enable']).toBe(true);
    expect(service.getNat().mappingTtl).toBe(1800);
  });

  it('拒绝非法自定义源且不写入任何字段', () => {
    const store = new MemoryStore();
    const service = new Aria2SettingsService(store);
    const result = service.save({
      geoip: {
        enabled: true,
        source: 'custom',
        customUrl: 'ftp://example.com/db.csv',
      },
    });
    expect(result.ok).toBe(false);
    expect(result.issues.length).toBeGreaterThan(0);
    expect(store.data.geoip).toBeUndefined();
  });

  it('旧版扁平键变更会同步到域对象', () => {
    const store = new MemoryStore();
    const service = new Aria2SettingsService(store);
    service.syncLegacyKeys({ 'enable-upnp': false });
    expect(service.getNat().enabled).toBe(false);
    expect(store.data['enable-upnp']).toBe(false);
  });
});
