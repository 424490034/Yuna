import {
  DEFAULT_TRACKER_SETTINGS,
  TRACKER_MAX_CANDIDATES,
} from '../constants';
import { selectTrackers } from '../selector';
import type {
  TrackerHealth,
  TrackerSettings,
  TrackerSource,
  TrackerSourceSnapshot,
} from '../types';

/** 构造来源 */
const makeSource = (
  id: string,
  url: string,
  enabled = true,
): TrackerSource => ({
  id,
  label: id,
  url,
  builtin: false,
  enabled,
  cdn: false,
});

/** 构造快照 */
const makeSnapshot = (
  id: string,
  url: string,
  urls: string[],
  now: number,
): TrackerSourceSnapshot => ({
  id,
  url,
  kind: 'tracker',
  urls,
  lastAttemptAt: now,
  lastSuccessAt: now,
  contentChangedAt: now,
  error: null,
  failures: 0,
  nextRetryAt: null,
});

/** 构造健康记录 */
const makeHealth = (
  url: string,
  now: number,
  ok: boolean[],
): TrackerHealth => ({
  url,
  protocol: 'http',
  status: ok[ok.length - 1] ? 'healthy' : 'unreachable',
  lastProbeMs: 100,
  lastProbeAt: now,
  successCount: ok.filter(Boolean).length,
  failCount: ok.filter((item) => !item).length,
  successRate: ok.filter(Boolean).length / ok.length,
  samples: ok.map((item) => ({ at: now, ok: item })),
  routeKey: 'route',
  evidence: 'http',
});

/** 构造配置 */
const makeSettings = (
  sources: TrackerSource[],
  patch: Partial<TrackerSettings> = {},
): TrackerSettings => ({
  ...DEFAULT_TRACKER_SETTINGS,
  sources,
  blacklistSources: [],
  probeEnabled: false,
  maxTrackerCount: 10,
  ...patch,
});

describe('selectTrackers', () => {
  const now = Date.now();

  it('跨来源去重并合并来源标识', () => {
    const sources = [
      makeSource('a', 'https://a.example/list.txt'),
      makeSource('b', 'https://b.example/list.txt'),
    ];
    const snapshots = {
      'tracker:a': makeSnapshot('a', sources[0].url, ['http://h1.example/announce'], now),
      'tracker:b': makeSnapshot('b', sources[1].url, ['http://h1.example/announce'], now),
    };

    const result = selectTrackers({
      settings: makeSettings(sources),
      snapshots,
      health: {},
      previous: [],
      firstSeen: {},
      now,
    });

    expect(result.effective).toEqual(['http://h1.example/announce']);
    expect(result.candidates[0].sourceIds).toEqual(['a', 'b']);
  });

  it('剔除黑名单与手动黑名单', () => {
    const sources = [makeSource('a', 'https://a.example/list.txt')];
    const snapshots = {
      'tracker:a': makeSnapshot(
        'a',
        sources[0].url,
        ['http://h1.example/announce', 'http://h2.example/announce'],
        now,
      ),
    };
    const result = selectTrackers({
      settings: makeSettings(sources),
      snapshots,
      health: {},
      previous: [],
      firstSeen: {},
      now,
      manualBlacklist: ['http://h2.example/announce'],
    });

    expect(result.effective).toEqual(['http://h1.example/announce']);
    expect(result.candidates.map((item) => item.reason)).toContain('blacklisted');
  });

  it('遵守最大数量并做同 host 去重', () => {
    const sources = [makeSource('a', 'https://a.example/list.txt')];
    const snapshots = {
      'tracker:a': makeSnapshot(
        'a',
        sources[0].url,
        [
          'http://h1.example/announce',
          'http://h1.example/other',
          'http://h2.example/announce',
        ],
        now,
      ),
    };
    const result = selectTrackers({
      settings: makeSettings(sources, { maxTrackerCount: 2 }),
      snapshots,
      health: {},
      previous: [],
      firstSeen: {},
      now,
    });

    expect(result.effective).toHaveLength(2);
    const hosts = result.effective.map((url) => new URL(url).hostname);
    expect(new Set(hosts).size).toBe(2);
  });

  it('连续失败且低于成功率的 Tracker 进入冷却', () => {
    const url = 'http://h1.example/announce';
    const sources = [makeSource('a', 'https://a.example/list.txt')];
    const snapshots = {
      'tracker:a': makeSnapshot('a', sources[0].url, [url], now),
    };
    const result = selectTrackers({
      settings: makeSettings(sources, { probeEnabled: true, minSuccessRate: 0.5 }),
      snapshots,
      health: { [url]: makeHealth(url, now, [false, false, false]) },
      previous: [],
      firstSeen: {},
      now,
      routeKey: 'route',
    });

    expect(result.effective).toEqual([]);
    expect(result.candidates[0].reason).toBe('cooldown');
  });

  it('候选数量不超过上限', () => {
    const url = 'http://h1.example/announce';
    const sources = [makeSource('a', 'https://a.example/list.txt')];
    const snapshots = {
      'tracker:a': makeSnapshot('a', sources[0].url, [url], now),
    };
    const result = selectTrackers({
      settings: makeSettings(sources),
      snapshots,
      health: {},
      previous: [],
      firstSeen: {},
      now,
    });
    expect(result.candidates.length).toBeLessThanOrEqual(TRACKER_MAX_CANDIDATES);
  });
});
