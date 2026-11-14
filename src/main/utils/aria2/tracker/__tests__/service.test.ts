import axios from 'axios';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_TRACKER_SETTINGS,
} from '../constants';
import { TrackerService } from '../service';
import type { TrackerSource, TrackerSettings } from '../types';

jest.mock('axios');

/** axios mock */
const mockedAxios = axios as jest.Mocked<typeof axios>;

/** 构造来源 */
const source: TrackerSource = {
  id: 'source-a',
  label: 'Source A',
  url: 'https://a.example/list.txt',
  builtin: true,
  enabled: true,
  cdn: false,
};

/**
 * 构造配置
 * @returns Tracker 配置
 */
const makeSettings = (): TrackerSettings => ({
  ...DEFAULT_TRACKER_SETTINGS,
  sources: [source],
  blacklistSources: [],
  probeEnabled: false,
  maxTrackerCount: 10,
});

describe('TrackerService', () => {
  let dir = '';

  beforeEach(async () => {
    jest.resetAllMocks();
    dir = await fs.mkdtemp(join(tmpdir(), 'tracker-service-'));
    mockedAxios.get.mockResolvedValue({
      status: 200,
      headers: { etag: '"v1"' },
      data: 'http://h1.example/announce\nhttp://h2.example/announce',
    } as never);
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('同步后选择 Tracker 并写入历史', async () => {
    const applyToEngine = jest.fn().mockResolvedValue(undefined);
    const service = new TrackerService({
      loadSettings: makeSettings,
      saveSettings: jest.fn(),
      getProxy: () => ({ enable: false, server: '', scope: [] }),
      getStateFilePath: () => join(dir, 'state.json'),
      applyToEngine,
      report: jest.fn(),
    });

    await service.sync('manual');
    const list = await service.getList();

    expect(list.effective).toHaveLength(2);
    expect(list.history).toHaveLength(1);
    expect(list.revision).toBe(1);
    expect(list.pendingEngineApply).toBe(false);
    expect(applyToEngine).toHaveBeenCalledWith(list.effective, []);
    expect(list.snapshots['tracker:source-a'].etag).toBe('"v1"');
  });

  it('引擎应用失败时保留待应用标记，恢复后重推', async () => {
    const applyToEngine = jest
      .fn()
      .mockRejectedValueOnce(new Error('engine offline'))
      .mockResolvedValue(undefined);
    const service = new TrackerService({
      loadSettings: makeSettings,
      saveSettings: jest.fn(),
      getProxy: () => ({ enable: false, server: '', scope: [] }),
      getStateFilePath: () => join(dir, 'state.json'),
      applyToEngine,
      report: jest.fn(),
    });

    await service.sync('manual');
    let list = await service.getList();
    expect(list.pendingEngineApply).toBe(true);

    await service.applyPendingEngine();
    list = await service.getList();
    expect(list.pendingEngineApply).toBe(false);
    expect(applyToEngine).toHaveBeenCalledTimes(2);
  });
});
