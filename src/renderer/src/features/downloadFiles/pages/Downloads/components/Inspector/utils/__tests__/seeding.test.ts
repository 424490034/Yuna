import type { DownloadTaskView } from '../../../../types';
import { buildSeedingMetrics, resolveSeedingAnomaly } from '../seeding';

/**
 * 创建做种任务视图
 * @param overrides 覆盖字段
 * @returns 任务视图
 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo',
  type: 'bt',
  status: 'active',
  tone: 'seeding',
  statusText: '做种中',
  totalBytes: 1000,
  completedBytes: 1000,
  downloadSpeed: 0,
  uploadSpeed: 20,
  connections: 2,
  etaSeconds: null,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: true,
  uris: [],
  isSeeding: true,
  ...overrides,
});

describe('Inspector seeding metrics', () => {
  it('起点缺失、晚于当前时间或早于创建时间时给出异常', () => {
    const now = 1_000_000;
    expect(resolveSeedingAnomaly(createTask(), null, now)).toBe('missing');
    expect(resolveSeedingAnomaly(createTask(), now + 1, now)).toBe('future');
    expect(
      resolveSeedingAnomaly(
        createTask({ createdAt: now - 100 }),
        now - 200,
        now,
      ),
    ).toBe('before-created');
  });

  it('起点异常时不做种时长，正常起点计算时长与分享率', () => {
    const now = 1_000_000;
    const invalid = buildSeedingMetrics(
      createTask({ createdAt: now - 1000 }),
      {
        gid: 'gid-1',
        status: 'active',
        totalLength: '1000',
        completedLength: '500',
        uploadLength: '1000',
        downloadSpeed: '0',
        uploadSpeed: '20',
        connections: '2',
        dir: 'C:/downloads',
        files: [],
        verifiedLength: '0',
        verifyIntegrityPending: 'false',
      },
      undefined,
      now,
    );
    expect(invalid.anomaly).toBe('missing');
    expect(invalid.durationText).toBe('—');
    expect(invalid.ratioText).toBe('2.00');

    const valid = buildSeedingMetrics(
      createTask({ finishedAt: now - 60_000 }),
      undefined,
      undefined,
      now,
    );
    expect(valid.anomaly).toBeNull();
    expect(valid.durationText).toBe('00:01:00');
  });
});
