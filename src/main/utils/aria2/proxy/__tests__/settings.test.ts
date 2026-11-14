import {
  migrateLegacyProxySettings,
  needsProxyMigration,
  normalizeProxySettings,
} from '../settings';

describe('proxy settings', () => {
  it('迁移旧版扁平代理配置', () => {
    const migrated = migrateLegacyProxySettings({
      enable: true,
      server: 'socks5://user:pass@127.0.0.1:1080',
      bypass: 'localhost, .example.com',
      scope: ['download', 'update-trackers'],
    });
    expect(migrated).toMatchObject({
      enabled: true,
      protocol: 'socks5',
      host: '127.0.0.1',
      port: 1080,
      user: 'user',
      password: 'pass',
      bypass: ['localhost', '.example.com'],
      scopes: {
        download: true,
        updateTrackers: true,
        updateApp: false,
        plugins: true,
      },
    });
  });

  it('识别需要迁移的旧配置', () => {
    expect(needsProxyMigration({ enable: true })).toBe(true);
    expect(
      needsProxyMigration(normalizeProxySettings({ enabled: false })),
    ).toBe(false);
  });

  it('拒绝非法主机并回退默认端口', () => {
    const settings = normalizeProxySettings({
      enabled: true,
      protocol: 'http',
      host: 'http://bad host',
      port: 0,
    });
    expect(settings.host).toBe('');
    expect(settings.port).toBe(8080);
  });
});
