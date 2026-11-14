import { BUILTIN_TRACKER_SOURCES, DEFAULT_TRACKER_SETTINGS } from '../../../../../../../main/utils/aria2/tracker/constants';
import type {
  TrackerListResponse,
  TrackerSource,
} from '../../../../../../../main/utils/aria2/tracker/types';
import {
  buildBlacklistRows,
  buildEffectiveRows,
  mergeSourceUrls,
} from '../utils';

/** 构造列表响应 */
const makeList = (): TrackerListResponse => ({
  effective: ['http://h1.example/announce'],
  blacklist: ['http://bad.example/announce'],
  manualBlacklist: [],
  healthMap: {
    'http://h1.example/announce': {
      url: 'http://h1.example/announce',
      protocol: 'http',
      status: 'healthy',
      lastProbeMs: 120,
      lastProbeAt: 1_700_000_000_000,
      successCount: 1,
      failCount: 0,
      successRate: 1,
    },
  },
  sourceMap: {
    'http://h1.example/announce': ['source-a'],
    'http://bad.example/announce': ['source-black'],
  },
  snapshots: {},
  candidates: [],
  history: [],
  firstSeen: {},
  lastSyncAt: 1_700_000_000_000,
  lastProbeAt: null,
  lastAttemptAt: null,
  nextCheckAt: null,
  revision: 1,
  pendingEngineApply: false,
  settings: {
    ...DEFAULT_TRACKER_SETTINGS,
    sources: [
      {
        id: 'source-a',
        label: 'Source A',
        url: 'https://a.example/list.txt',
        builtin: true,
        enabled: true,
        cdn: false,
      },
    ],
    blacklistSources: [
      {
        id: 'source-black',
        label: 'Source Black',
        url: 'https://b.example/black.txt',
        builtin: true,
        enabled: true,
        cdn: false,
      },
    ],
  },
  sync: {
    phase: 'idle',
    autoSync: true,
    intervalMs: 1,
    lastAttemptAt: 0,
    lastSyncAt: 0,
    trackerCount: 1,
    results: [],
    error: '',
  },
  builtinSources: BUILTIN_TRACKER_SOURCES,
});

describe('tracker page utils', () => {
  it('按 URL 与来源过滤有效 Tracker', () => {
    const list = makeList();
    expect(buildEffectiveRows(list, 'h1')).toHaveLength(1);
    expect(buildEffectiveRows(list, 'source a')).toHaveLength(1);
    expect(buildEffectiveRows(list, 'missing')).toHaveLength(0);
  });

  it('按来源过滤黑名单', () => {
    const list = makeList();
    expect(buildBlacklistRows(list, 'black')).toHaveLength(1);
    expect(buildBlacklistRows(list, 'other')).toHaveLength(0);
  });

  it('合并来源时启用命中的 URL 并追加自定义来源', () => {
    const current: TrackerSource[] = [];
    const [builtin] = BUILTIN_TRACKER_SOURCES;
    const merged = mergeSourceUrls(
      BUILTIN_TRACKER_SOURCES,
      current,
      [builtin.url, 'https://custom.example/list.txt'],
    );
    expect(merged.find((source) => source.url === builtin.url)?.enabled).toBe(true);
    expect(
      merged.find((source) => source.url === 'https://custom.example/list.txt'),
    ).toMatchObject({ builtin: false, enabled: true });
  });
});
