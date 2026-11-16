/**
 * @jest-environment node
 */
import { HttpError } from '../core/errors';
import {
  createDefaultSettings,
  mergeSettings,
  normalizeProxyUrl,
  normalizeTrackers,
  parseTrackerText,
} from '../core/settings';

describe('server settings validation', () => {
  it('默认设置为空代理与空 Tracker，且每次返回独立数组', () => {
    const settings = createDefaultSettings();
    expect(settings).toMatchObject({ proxyUrl: '', trackers: [] });
    expect(settings.nat.stunServers.length).toBeGreaterThan(0);
    expect(settings.geoip.enabled).toBe(false);
    expect(settings.speedLimit.base).toEqual({ download: 0, upload: 0 });
    expect(settings.notifications).toMatchObject({
      enabled: true,
      taskComplete: true,
      taskError: true,
      silent: false,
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

  it('拒绝非法代理地址', () => {
    const proxies = [
      'ftp://127.0.0.1:21',
      'socks4://127.0.0.1:1080',
      'not-a-url',
      'http://',
      'http://127.0.0.1:7890\n',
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

  it('合并部分设置并保留未提交字段', () => {
    const defaults = createDefaultSettings();
    const current = {
      ...defaults,
      trackers: ['udp://tracker.example:6969/announce'],
    };
    expect(
      mergeSettings(current, { proxyUrl: 'socks5://127.0.0.1:1080' }),
    ).toEqual({
      ...defaults,
      proxyUrl: 'socks5://127.0.0.1:1080',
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
      },
    };
    expect(
      mergeSettings(current, {
        notifications: { taskComplete: false } as never,
      }).notifications,
    ).toEqual({
      ...defaults.notifications,
      enabled: false,
      taskComplete: false,
      taskError: false,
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
  });
});
