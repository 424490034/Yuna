/**
 * @jest-environment node
 */
import { HttpError } from '../core/errors';
import {
  assertAria2ProxyUrl,
  createDefaultSettings,
  mergeSettings,
  normalizeNoProxy,
  normalizeProxyUrl,
  normalizeTrackers,
  parseTrackerText,
  type ServerSettings,
} from '../core/settings';

describe('server settings validation', () => {
  it('默认设置为空代理与空 Tracker，且每次返回独立数组', () => {
    const settings = createDefaultSettings();
    expect(settings).toMatchObject({
      proxyUrl: '',
      trackers: [],
      blacklist: [],
      probeEnabled: true,
      autoSyncHours: 0,
      minSuccessRate: 0.5,
    });
    expect(settings.nat.stunServers.length).toBeGreaterThan(0);
    expect(settings.geoip.enabled).toBe(false);
    expect(settings.speedLimit.base).toEqual({ download: 0, upload: 0 });
    expect(settings.notifications).toMatchObject({
      enabled: true,
      taskComplete: true,
      taskError: true,
      system: true,
      plugin: true,
      silent: false,
      durationSec: 5,
      silentHours: { enabled: false, start: '22:00', end: '07:00' },
      unreadPolicy: { byDefault: true, silentUnread: true },
    });
    settings.trackers.push('udp://tracker.example:6969/announce');
    expect(createDefaultSettings().trackers).toEqual([]);
  });

  it('接受空代理与受支持协议的代理地址', () => {
    expect(normalizeProxyUrl('')).toBe('');
    const proxies = [
      'http://127.0.0.1:7890',
      'https://proxy.example:8443',
      'socks5://127.0.0.1:1080',
      'socks5h://user:pass@127.0.0.1:1080',
    ];
    for (const proxy of proxies) {
      expect(normalizeProxyUrl(proxy)).toBe(proxy);
    }
  });

  it('拆分代理 URL 中的账号密码并支持独立更新', () => {
    const defaults = createDefaultSettings();
    const merged = mergeSettings(defaults, {
      proxyUrl: 'http://user:pass@127.0.0.1:7890',
    });
    expect(merged.proxyUrl).toBe('http://127.0.0.1:7890');
    expect(merged.proxyUsername).toBe('user');
    expect(merged.proxyPassword).toBe('pass');

    const updated = mergeSettings(merged, { proxyUsername: 'next-user' });
    expect(updated.proxyUrl).toBe('http://127.0.0.1:7890');
    expect(updated.proxyUsername).toBe('next-user');
    expect(updated.proxyPassword).toBe('pass');

    const cleared = mergeSettings(updated, { proxyPassword: '' });
    expect(cleared.proxyUsername).toBe('next-user');
    expect(cleared.proxyPassword).toBe('');
  });

  it('清空代理地址时清除代理凭据，拒绝非法凭据', () => {
    const merged = mergeSettings(createDefaultSettings(), {
      proxyUrl: 'http://user:pass@127.0.0.1:7890',
    });
    const cleared = mergeSettings(merged, { proxyUrl: '' });
    expect(cleared.proxyUrl).toBe('');
    expect(cleared.proxyUsername).toBe('');
    expect(cleared.proxyPassword).toBe('');
    expect(() => mergeSettings(merged, { proxyPassword: 1 as never })).toThrow(
      HttpError,
    );
    expect(() =>
      mergeSettings(merged, { proxyUsername: 'bad\u0000name' }),
    ).toThrow(HttpError);
  });

  it('拒绝非法代理地址', () => {
    const proxies = [
      'ftp://127.0.0.1:21',
      'socks4://127.0.0.1:1080',
      'not-a-url',
      'http://',
      'http://127.0.0.1:7890\n',
      'http://127.0.0.1:0',
    ];
    for (const proxy of proxies) {
      expect(() => normalizeProxyUrl(proxy)).toThrow(HttpError);
    }
    expect(() => normalizeProxyUrl(123)).toThrow(HttpError);
  });

  it('接受并去重受支持协议的 Tracker', () => {
    expect(
      normalizeTrackers([
        'udp://tracker.example:6969/announce',
        'http://tracker.example/announce',
        'https://tracker.example/announce',
        ' udp://tracker.example:6969/announce ',
        '',
      ]),
    ).toEqual([
      'udp://tracker.example:6969/announce',
      'http://tracker.example/announce',
      'https://tracker.example/announce',
    ]);
  });

  it('拒绝非法 Tracker 与超量列表', () => {
    expect(() => normalizeTrackers(['ftp://tracker.example/announce'])).toThrow(
      HttpError,
    );
    expect(() => normalizeTrackers(['udp://tracker.example:6969/announce\n'])).toThrow(
      HttpError,
    );
    expect(() => normalizeTrackers('not-an-array')).toThrow(HttpError);
    const tooMany = Array.from(
      { length: 1001 },
      (_item, index) => `udp://tracker${index}.example:6969/announce`,
    );
    expect(() => normalizeTrackers(tooMany)).toThrow(HttpError);
  });

  it('按换行与逗号解析 Tracker 文本', () => {
    const text = [
      'udp://a.example:6969/announce',
      'http://b.example/announce,https://c.example/announce',
      '',
      '  udp://d.example:6969/announce  ',
    ].join('\r\n');
    expect(parseTrackerText(text)).toEqual([
      'udp://a.example:6969/announce',
      'http://b.example/announce',
      'https://c.example/announce',
      'udp://d.example:6969/announce',
    ]);
  });

  it('向后兼容旧设置并补全 Tracker 选项默认值', () => {
    const settings = mergeSettings(
      createDefaultSettings(),
      {
        proxyUrl: '',
        trackers: ['udp://tracker.example:6969/announce'],
      } as never,
    );
    expect(settings.blacklist).toEqual([]);
    expect(settings.sourceUrl).toBeUndefined();
    expect(settings.probeEnabled).toBe(true);
    expect(settings.autoSyncHours).toBe(0);
    expect(settings.minSuccessRate).toBe(0.5);
    expect(settings.notifications).toMatchObject({
      system: true,
      plugin: true,
      durationSec: 5,
    });
  });

  it('校验黑名单与 Tracker 选项', () => {
    const defaults = createDefaultSettings();
    expect(
      mergeSettings(defaults, {
        trackers: [
          'udp://tracker.example:6969/announce',
          'http://other.example/announce',
        ],
        blacklist: [
          'http://other.example/announce',
          'http://other.example/announce',
        ],
        sourceUrl: 'https://example.com/trackers.txt',
        probeEnabled: false,
        autoSyncHours: 12,
        minSuccessRate: 0.8,
      }),
    ).toMatchObject({
      trackers: [
        'udp://tracker.example:6969/announce',
        'http://other.example/announce',
      ],
      blacklist: ['http://other.example/announce'],
      sourceUrl: 'https://example.com/trackers.txt',
      probeEnabled: false,
      autoSyncHours: 12,
      minSuccessRate: 0.8,
    });
    expect(() => mergeSettings(defaults, { blacklist: [1] as never })).toThrow(
      HttpError,
    );
    expect(() =>
      mergeSettings(defaults, { sourceUrl: 'ftp://tracker.example/list' }),
    ).toThrow(HttpError);
    expect(() => mergeSettings(defaults, { autoSyncHours: -1 })).toThrow(
      HttpError,
    );
    expect(() => mergeSettings(defaults, { minSuccessRate: 2 })).toThrow(
      HttpError,
    );
    expect(() => mergeSettings(defaults, { probeEnabled: 'yes' as never })).toThrow(
      HttpError,
    );
  });

  it('合并部分设置并保留未提交字段', () => {
    const defaults = createDefaultSettings();
    const current = {
      ...defaults,
      trackers: ['udp://tracker.example:6969/announce'],
    };
    expect(
      mergeSettings(current, {
        proxyUrl: 'http://127.0.0.1:7890',
        noProxy: 'localhost,192.168.1.0/24',
      }),
    ).toEqual({
      ...defaults,
      proxyUrl: 'http://127.0.0.1:7890',
      noProxy: 'localhost,192.168.1.0/24',
      trackers: ['udp://tracker.example:6969/announce'],
    });
    expect(mergeSettings(current, { trackers: [] })).toEqual({
      ...defaults,
      trackers: [],
    });
    expect(() => mergeSettings(current, null as never)).toThrow(HttpError);
    expect(() => mergeSettings(current, { proxyUrl: 'ftp://x' })).toThrow(
      HttpError,
    );
  });

  it('通知偏好缺失字段回退默认并支持部分更新', () => {
    const defaults = createDefaultSettings();
    expect(
      mergeSettings(defaults, {
        notifications: { silent: true } as never,
      }).notifications,
    ).toEqual({
      ...defaults.notifications,
      silent: true,
    });

    const current = {
      ...defaults,
      notifications: {
        ...defaults.notifications,
        enabled: false,
        taskError: false,
        system: false,
      },
    };
    expect(
      mergeSettings(current, {
        notifications: { taskComplete: false, plugin: false, durationSec: 30 } as never,
      }).notifications,
    ).toEqual({
      ...defaults.notifications,
      enabled: false,
      taskComplete: false,
      taskError: false,
      system: false,
      plugin: false,
      durationSec: 30,
    });
  });

  it('拒绝非法通知偏好', () => {
    const defaults = createDefaultSettings();
    expect(() =>
      mergeSettings(defaults, {
        notifications: 'invalid' as never,
      }),
    ).toThrow(HttpError);
    expect(() =>
      mergeSettings(defaults, {
        notifications: { enabled: 'yes' } as never,
      }),
    ).toThrow(HttpError);
    expect(() =>
      mergeSettings(defaults, {
        notifications: { plugin: 1 } as never,
      }),
    ).toThrow(HttpError);
  });

  it('拒绝越界或非整数的通知聚合时长', () => {
    const defaults = createDefaultSettings();
    for (const durationSec of [0, -1, 1.5, 86401, '5']) {
      expect(() =>
        mergeSettings(defaults, {
          notifications: { durationSec } as never,
        }),
      ).toThrow(HttpError);
    }
  });

  it('静默时段与未读策略默认关闭且向后兼容', () => {
    const defaults = createDefaultSettings();
    expect(defaults.notifications.silentHours).toEqual({
      enabled: false,
      start: '22:00',
      end: '07:00',
    });
    expect(defaults.notifications.unreadPolicy).toEqual({
      byDefault: true,
      silentUnread: true,
    });
    const merged = mergeSettings(defaults, {
      notifications: {
        enabled: false,
        silent: true,
        durationSec: 9,
      } as never,
    });
    expect(merged.notifications.silentHours).toEqual(
      defaults.notifications.silentHours,
    );
    expect(merged.notifications.unreadPolicy).toEqual(
      defaults.notifications.unreadPolicy,
    );
  });

  it('静默时段支持跨午夜与嵌套局部更新', () => {
    const defaults = createDefaultSettings();
    const current = {
      ...defaults,
      notifications: {
        ...defaults.notifications,
        silentHours: { enabled: true, start: '22:30', end: '06:30' },
      },
    };
    const merged = mergeSettings(current, {
      notifications: {
        silentHours: { start: '23:00' },
      } as never,
    });
    expect(merged.notifications.silentHours).toEqual({
      enabled: true,
      start: '23:00',
      end: '06:30',
    });
    const unread = mergeSettings(merged, {
      notifications: {
        unreadPolicy: { silentUnread: false },
      } as never,
    });
    expect(unread.notifications.unreadPolicy).toEqual({
      byDefault: true,
      silentUnread: false,
    });
  });

  it('限速补丁深合并并保留未提交的档位与日程字段', () => {
    const current: ServerSettings = createDefaultSettings();
    current.speedLimit = {
      base: { download: 2048, upload: 64 },
      alt: { download: 512, upload: 32 },
      turtle: 'auto',
      auto: {
        schedule: {
          enabled: false,
          from: '22:00',
          to: '06:00',
          days: [1, 2],
        },
        videoApp: { enabled: true, processNames: ['vlc'] },
        adaptive: {
          enabled: true,
          linkDown: 4000,
          linkUp: 400,
          headroomPercent: 50,
          speedTest: {
            providers: [],
            selectedProviderId: '',
            concurrency: 4,
            maxDurationSec: 10,
            maxDataMB: 1024,
          },
        },
      },
    };

    const scheduleMerged = mergeSettings(current, {
      speedLimit: {
        auto: { schedule: { enabled: true, days: [3] } },
      },
    } as unknown as Partial<ServerSettings>);
    expect(scheduleMerged.speedLimit.base).toEqual({
      download: 2048,
      upload: 64,
    });
    expect(scheduleMerged.speedLimit.alt).toEqual({
      download: 512,
      upload: 32,
    });
    expect(scheduleMerged.speedLimit.turtle).toBe('auto');
    expect(scheduleMerged.speedLimit.auto.schedule).toEqual({
      enabled: true,
      from: '22:00',
      to: '06:00',
      days: [3],
    });
    expect(scheduleMerged.speedLimit.auto.videoApp).toEqual({
      enabled: true,
      processNames: ['vlc'],
    });
    expect(scheduleMerged.speedLimit.auto.adaptive.linkDown).toBe(4000);

    const baseMerged = mergeSettings(current, {
      speedLimit: { base: { download: 4096 } },
    } as unknown as Partial<ServerSettings>);
    expect(baseMerged.speedLimit.base).toEqual({
      download: 4096,
      upload: 64,
    });
    expect(baseMerged.speedLimit.auto).toEqual(current.speedLimit.auto);
  });

  it('拒绝非法静默时段与未读策略', () => {
    const defaults = createDefaultSettings();
    const invalidTimes = ['24:00', '7:00', '07:60', '7-00', '', 730];
    for (const start of invalidTimes) {
      expect(() =>
        mergeSettings(defaults, {
          notifications: { silentHours: { start } } as never,
        }),
      ).toThrow(HttpError);
    }
    for (const end of invalidTimes) {
      expect(() =>
        mergeSettings(defaults, {
          notifications: { silentHours: { end } } as never,
        }),
      ).toThrow(HttpError);
    }
    expect(() =>
      mergeSettings(defaults, {
        notifications: { silentHours: 'invalid' } as never,
      }),
    ).toThrow(HttpError);
    expect(() =>
      mergeSettings(defaults, {
        notifications: { silentHours: { enabled: 'yes' } } as never,
      }),
    ).toThrow(HttpError);
    expect(() =>
      mergeSettings(defaults, {
        notifications: { unreadPolicy: 'invalid' } as never,
      }),
    ).toThrow(HttpError);
    expect(() =>
      mergeSettings(defaults, {
        notifications: { unreadPolicy: { byDefault: 1 } } as never,
      }),
    ).toThrow(HttpError);
  });

  it('aria2 代理协议边界：拒绝 SOCKS5 并放行 HTTP/HTTPS', () => {
    expect(() => assertAria2ProxyUrl('http://127.0.0.1:7890')).not.toThrow();
    expect(() => assertAria2ProxyUrl('https://proxy.example:8443')).not.toThrow();
    expect(() => assertAria2ProxyUrl('socks5://127.0.0.1:1080')).toThrow(
      'aria2 1.36 不支持 SOCKS5/SOCKS5H 代理',
    );
  });

  it('no-proxy 列表校验域名与网段', () => {
    expect(normalizeNoProxy('localhost,192.168.1.0/24')).toBe(
      'localhost,192.168.1.0/24',
    );
    expect(() => normalizeNoProxy('http://example.com')).toThrow(HttpError);
    expect(() => normalizeNoProxy(1 as unknown as string)).toThrow(HttpError);
  });

  it('非法代理错误信息不泄露认证凭据', () => {
    try {
      normalizeProxyUrl('http://user:secret@');
      throw new Error('expected invalid proxy');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      expect(message).not.toContain('secret');
      expect(message).toContain('***');
    }
  });
});
