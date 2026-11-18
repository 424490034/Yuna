/**
 * @jest-environment node
 */
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { createDefaultSettings, mergeSettings } from '../core/settings';
import type { ServerSettings, UpdateSettingsOptions } from '../core/settings';
import {
  computeEffectiveTrackers,
  createTrackerService,
  FileTrackerStateStore,
  parseTrackerState,
} from '../core/tracker';
import type {
  TrackerHealthEntry,
  TrackerProbeResult,
} from '../core/tracker';

/** 构造健康记录 */
const entry = (
  url: string,
  ok: boolean,
  samples: number,
): TrackerHealthEntry => ({
  url,
  transport: 'http',
  reachable: ok,
  status: ok ? 200 : 500,
  latencyMs: 10,
  lastError: ok ? '' : 'HTTP 500',
  lastProbeAt: 1,
  successRate: ok ? 1 : 0,
  samples: Array.from({ length: samples }, () => ({
    at: 1,
    ok,
    latencyMs: 10,
  })),
});

describe('tracker effective filtering', () => {
  it('移除黑名单并在样本不足时保留', () => {
    const effective = computeEffectiveTrackers({
      trackers: ['http://a/announce', 'http://b/announce'],
      blacklist: ['http://b/announce'],
      health: {},
      minSuccessRate: 0.5,
    });
    expect(effective).toEqual(['http://a/announce']);
  });

  it('按成功率过滤且全部失败时回退候选', () => {
    const trackers = ['http://a/announce', 'http://b/announce'];
    const health = {
      'http://a/announce': entry('http://a/announce', true, 3),
      'http://b/announce': entry('http://b/announce', false, 3),
    };
    expect(
      computeEffectiveTrackers({
        trackers,
        blacklist: [],
        health,
        minSuccessRate: 0.5,
      }),
    ).toEqual(['http://a/announce']);

    const failed = {
      'http://a/announce': entry('http://a/announce', false, 3),
      'http://b/announce': entry('http://b/announce', false, 3),
    };
    expect(
      computeEffectiveTrackers({
        trackers,
        blacklist: [],
        health: failed,
        minSuccessRate: 0.5,
      }),
    ).toHaveLength(2);
  });
});

describe('tracker service', () => {
  let root = '';
  let stateFile = '';
  let settings: ServerSettings;
  let updateCalls: Array<{
    input: Partial<ServerSettings>;
    options?: UpdateSettingsOptions;
  }>;
  let probeResults: TrackerProbeResult[];

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-tracker-'));
    stateFile = path.join(root, 'tracker-state.json');
    settings = createDefaultSettings();
    updateCalls = [];
    probeResults = [];
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  /**
   * 创建测试服务
   * @returns 服务与保存调用
   */
  const createService = () => {
    const service = createTrackerService({
      getSettings: async () => settings,
      updateSettings: async (input, options) => {
        updateCalls.push({ input, options });
        settings = mergeSettings(settings, input);
        return settings;
      },
      stateFile,
      fetchList: async () => [
        'http://a/announce',
        'http://b/announce',
      ],
      probe: async () => probeResults,
      now: () => 1000,
      minSamples: 1,
    });
    return service;
  };

  it('设置黑名单后立即下发有效列表', async () => {
    settings = mergeSettings(settings, {
      trackers: ['http://a/announce', 'http://b/announce'],
    });
    const service = createService();
    const status = await service.setBlacklist(['http://b/announce']);
    expect(status.blacklist).toEqual(['http://b/announce']);
    expect(status.effective).toEqual(['http://a/announce']);
    expect(updateCalls[0].input).toEqual({
      blacklist: ['http://b/announce'],
    });
    expect(updateCalls[1].options?.effectiveTrackers).toEqual([
      'http://a/announce',
    ]);
  });

  it('探测后持久化健康状态并过滤低成功率 Tracker', async () => {
    settings = mergeSettings(settings, {
      trackers: ['http://a/announce', 'http://b/announce'],
    });
    probeResults = [
      {
        url: 'http://a/announce',
        transport: 'http',
        reachable: true,
        status: 200,
        latencyMs: 5,
        error: '',
        probedAt: 1000,
      },
      {
        url: 'http://b/announce',
        transport: 'http',
        reachable: false,
        status: 500,
        latencyMs: 8,
        error: 'HTTP 500',
        probedAt: 1000,
      },
    ];
    const service = createService();
    const status = await service.probeAll();
    expect(status.effective).toEqual(['http://a/announce']);
    expect(status.health['http://b/announce'].successRate).toBe(0);
    const saved = JSON.parse(await fs.readFile(stateFile, 'utf8')) as {
      entries: Record<string, TrackerHealthEntry>;
    };
    expect(saved.entries['http://a/announce'].reachable).toBe(true);
    expect(
      updateCalls.some(
        (call) =>
          call.options?.effectiveTrackers?.length === 1 &&
          call.options.effectiveTrackers[0] === 'http://a/announce',
      ),
    ).toBe(true);
  });

  it('关闭健康探测时不使用历史成功率筛选', async () => {
    settings = mergeSettings(settings, {
      trackers: ['http://a/announce', 'http://b/announce'],
      probeEnabled: false,
    });
    const store = new FileTrackerStateStore(stateFile);
    await store.write({
      version: 1,
      updatedAt: 1,
      lastSyncAt: null,
      entries: {
        'http://a/announce': entry('http://a/announce', false, 3),
        'http://b/announce': entry('http://b/announce', false, 3),
      },
    });
    const status = await createService().getStatus();
    expect(status.effective).toEqual([
      'http://a/announce',
      'http://b/announce',
    ]);
  });

  it('全部 Tracker 失败时仍返回非空有效列表', async () => {
    settings = mergeSettings(settings, {
      trackers: ['http://a/announce', 'http://b/announce'],
    });
    probeResults = ['http://a/announce', 'http://b/announce'].map((url) => ({
      url,
      transport: 'http' as const,
      reachable: false,
      status: 500,
      latencyMs: 8,
      error: 'HTTP 500',
      probedAt: 1000,
    }));
    const service = createService();
    const status = await service.probeAll();
    expect(status.effective).toHaveLength(2);
  });

  it('从订阅同步、探测并记录最近同步时间', async () => {
    const service = createService();
    const status = await service.sync({
      sourceUrl: 'https://example.com/trackers.txt',
    });
    expect(status.trackers).toEqual([
      'http://a/announce',
      'http://b/announce',
    ]);
    expect(status.settings.sourceUrl).toBe('https://example.com/trackers.txt');
    expect(status.lastSyncAt).toBe(1000);
    const saved = JSON.parse(await fs.readFile(stateFile, 'utf8')) as {
      lastSyncAt: number;
    };
    expect(saved.lastSyncAt).toBe(1000);
  });

  it('状态文件损坏时回退空状态', async () => {
    await fs.mkdir(path.dirname(stateFile), { recursive: true });
    await fs.writeFile(stateFile, '{ broken', 'utf8');
    const store = new FileTrackerStateStore(stateFile);
    const state = await store.read();
    expect(state.entries).toEqual({});
    expect(state.lastSyncAt).toBeNull();
    expect(parseTrackerState('[]').entries).toEqual({});
  });
});
