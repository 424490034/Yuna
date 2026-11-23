/**
 * @jest-environment node
 */
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HttpError } from '../core/errors';
import {
  DEFAULT_TUNING_SETTINGS,
  MIB,
  buildTuningOptions,
  buildTuningRecommendations,
  mergeTuningBaseline,
  normalizeTuningPatch,
  normalizeTuningSettings,
  probeDiskSpace,
} from '../core/tuning';
import { createDefaultSettings, mergeSettings } from '../core/settings';

/** 1 GiB 字节数 */
const GIB = 1024 * MIB;

/** 示例统计 */
const stats = {
  downloadSpeed: 1024,
  uploadSpeed: 256,
  numActive: 5,
  numWaiting: 3,
  numStopped: 1,
  numStoppedTotal: 2,
};

describe('tuning settings validation', () => {
  it('默认值与 aria2 默认行为一致', () => {
    expect(DEFAULT_TUNING_SETTINGS).toEqual({
      maxConcurrentDownloads: 5,
      split: 5,
      maxConnectionPerServer: 1,
      minSplitSize: 20 * MIB,
      diskCache: 16 * MIB,
      fileAllocation: 'prealloc',
      btMaxPeers: 55,
      btRequestPeerSpeedLimit: 51200,
      seedRatio: 1,
      seedTime: 0,
      maxOverallDownloadLimit: 0,
      maxOverallUploadLimit: 0,
    });
  });

  it('接受合法补丁并忽略未知字段', () => {
    expect(
      normalizeTuningPatch({
        maxConcurrentDownloads: 8,
        split: 4,
        fileAllocation: 'falloc',
        seedRatio: 2.5,
        unknownField: 'ignored',
      }),
    ).toEqual({
      maxConcurrentDownloads: 8,
      split: 4,
      fileAllocation: 'falloc',
      seedRatio: 2.5,
    });
    expect(normalizeTuningPatch(null)).toEqual({});
  });

  it('拒绝非法类型、越界与非整数值', () => {
    const invalid = [
      { maxConcurrentDownloads: '5' },
      { split: 0 },
      { maxConnectionPerServer: 65 },
      { minSplitSize: MIB - 1 },
      { diskCache: -1 },
      { fileAllocation: 'copy' },
      { btMaxPeers: 2049 },
      { btRequestPeerSpeedLimit: 101 * MIB },
      { seedRatio: 101 },
      { seedTime: 525601 },
      { maxOverallDownloadLimit: 1025 * MIB },
      { maxOverallUploadLimit: 1025 * MIB },
      { split: 1.5 },
      { maxConcurrentDownloads: Number.NaN },
    ];
    for (const patch of invalid) {
      expect(() => normalizeTuningPatch(patch)).toThrow(HttpError);
    }
    expect(() => normalizeTuningPatch('invalid')).toThrow(HttpError);
  });

  it('缺失字段回退默认值并保留显式值', () => {
    expect(normalizeTuningSettings({ split: 3 })).toMatchObject({
      split: 3,
      maxConcurrentDownloads: 5,
      diskCache: 16 * MIB,
    });
  });

  it('合并设置时向后兼容旧数据', () => {
    const current = createDefaultSettings();
    expect(mergeSettings(current, {}).tuning).toEqual(
      DEFAULT_TUNING_SETTINGS,
    );

    const partial = mergeSettings(current, {
      tuning: { maxConcurrentDownloads: 10 },
    } as never);
    expect(partial.tuning.maxConcurrentDownloads).toBe(10);
    expect(partial.tuning.split).toBe(DEFAULT_TUNING_SETTINGS.split);

    expect(() =>
      mergeSettings(current, {
        tuning: { split: 0 },
      } as never),
    ).toThrow(HttpError);
  });

  it('将调优设置映射为 aria2 全局选项', () => {
    expect(buildTuningOptions(DEFAULT_TUNING_SETTINGS)).toEqual({
      'max-concurrent-downloads': '5',
      split: '5',
      'max-connection-per-server': '1',
      'min-split-size': String(20 * MIB),
      'disk-cache': String(16 * MIB),
      'file-allocation': 'prealloc',
      'bt-max-peers': '55',
      'bt-request-peer-speed-limit': '51200',
      'seed-ratio': '1',
      'seed-time': '0',
      'max-overall-download-limit': '0',
      'max-overall-upload-limit': '0',
    });
  });

  it('仅在即时限速为 0 时补入调优基线', () => {
    const tuning = {
      ...DEFAULT_TUNING_SETTINGS,
      maxOverallDownloadLimit: 1024,
      maxOverallUploadLimit: 2048,
    };
    expect(
      mergeTuningBaseline(
        {
          'max-overall-download-limit': '0',
          'max-overall-upload-limit': '4096',
        },
        tuning,
      ),
    ).toEqual({
      'max-overall-download-limit': '1024',
      'max-overall-upload-limit': '4096',
    });
  });
});

describe('tuning recommendations', () => {
  it('根据等待队列提升并发上限', () => {
    const recommendations = buildTuningRecommendations({
      tuning: DEFAULT_TUNING_SETTINGS,
      stats,
      disk: null,
    });
    expect(recommendations.map((item) => item.field)).toContain(
      'maxConcurrentDownloads',
    );
    const recommendation = recommendations.find(
      (item) => item.field === 'maxConcurrentDownloads',
    );
    expect(recommendation).toMatchObject({
      currentValue: 5,
      recommendedValue: 8,
    });
    expect(recommendation?.reason).toContain('等待任务');
  });

  it('根据分段数与连接上限给出约束建议', () => {
    const recommendations = buildTuningRecommendations({
      tuning: {
        ...DEFAULT_TUNING_SETTINGS,
        split: 8,
        maxConnectionPerServer: 2,
      },
      stats: null,
      disk: null,
    });
    expect(recommendations).toEqual([
      expect.objectContaining({
        field: 'maxConnectionPerServer',
        currentValue: 2,
        recommendedValue: 8,
      }),
    ]);
  });

  it('根据活动任务提升磁盘缓存与 BT 节点上限', () => {
    const fields = buildTuningRecommendations({
      tuning: DEFAULT_TUNING_SETTINGS,
      stats,
      disk: null,
    }).map((item) => item.field);
    expect(fields).toContain('diskCache');
    expect(fields).toContain('btMaxPeers');
  });

  it('做种无上限时建议设置做种比例', () => {
    const recommendations = buildTuningRecommendations({
      tuning: {
        ...DEFAULT_TUNING_SETTINGS,
        maxConnectionPerServer: DEFAULT_TUNING_SETTINGS.split,
        seedRatio: 0,
        seedTime: 0,
      },
      stats: null,
      disk: null,
    });
    expect(recommendations).toEqual([
      expect.objectContaining({
        field: 'seedRatio',
        currentValue: 0,
        recommendedValue: 1,
      }),
    ]);
  });

  it('无统计且配置合理时不产生随机建议', () => {
    const tuning = {
      ...DEFAULT_TUNING_SETTINGS,
      maxConnectionPerServer: DEFAULT_TUNING_SETTINGS.split,
    };
    expect(
      buildTuningRecommendations({
        tuning,
        stats: null,
        disk: null,
      }),
    ).toEqual([]);
    expect(
      buildTuningRecommendations({
        tuning,
        stats: null,
        disk: null,
      }),
    ).toEqual([]);
  });
});

describe('tuning disk recommendations', () => {
  /** 不触发其他建议的基线设置 */
  const baseTuning = {
    ...DEFAULT_TUNING_SETTINGS,
    maxConnectionPerServer: DEFAULT_TUNING_SETTINGS.split,
  };

  it('可用空间低于阈值时建议关闭文件预分配', () => {
    const recommendations = buildTuningRecommendations({
      tuning: baseTuning,
      stats: null,
      disk: {
        path: '/data',
        totalBytes: 100 * GIB,
        freeBytes: GIB,
        freeRatio: 0.01,
      },
    });
    expect(recommendations).toEqual([
      expect.objectContaining({
        field: 'fileAllocation',
        currentValue: 'prealloc',
        recommendedValue: 'none',
      }),
    ]);
    expect(recommendations[0].reason).toContain('GiB');
    expect(recommendations[0].reason).toContain('%');
  });

  it('可用比例过低时同样建议关闭文件预分配', () => {
    const recommendations = buildTuningRecommendations({
      tuning: baseTuning,
      stats: null,
      disk: {
        path: '/data',
        totalBytes: 1000 * GIB,
        freeBytes: 10 * GIB,
        freeRatio: 0.01,
      },
    });
    expect(recommendations).toEqual([
      expect.objectContaining({
        field: 'fileAllocation',
        recommendedValue: 'none',
      }),
    ]);
  });

  it('空间充足且当前关闭分配时建议启用预分配', () => {
    const recommendations = buildTuningRecommendations({
      tuning: { ...baseTuning, fileAllocation: 'none' },
      stats: null,
      disk: {
        path: '/data',
        totalBytes: 200 * GIB,
        freeBytes: 100 * GIB,
        freeRatio: 0.5,
      },
    });
    expect(recommendations).toEqual([
      expect.objectContaining({
        field: 'fileAllocation',
        currentValue: 'none',
        recommendedValue: 'prealloc',
      }),
    ]);
  });

  it('已符合建议时不重复给出分配模式建议', () => {
    expect(
      buildTuningRecommendations({
        tuning: { ...baseTuning, fileAllocation: 'none' },
        stats: null,
        disk: {
          path: '/data',
          totalBytes: 100 * GIB,
          freeBytes: GIB,
          freeRatio: 0.01,
        },
      }),
    ).toEqual([]);
    expect(
      buildTuningRecommendations({
        tuning: baseTuning,
        stats: null,
        disk: {
          path: '/data',
          totalBytes: 200 * GIB,
          freeBytes: 100 * GIB,
          freeRatio: 0.5,
        },
      }),
    ).toEqual([]);
  });

  it('磁盘探测失败时不影响现有建议', () => {
    const recommendations = buildTuningRecommendations({
      tuning: DEFAULT_TUNING_SETTINGS,
      stats,
      disk: null,
    });
    const fields = recommendations.map((item) => item.field);
    expect(fields).not.toContain('fileAllocation');
    expect(fields).toContain('maxConcurrentDownloads');
    expect(fields).toContain('diskCache');
  });

  it('低空间与充足空间建议互斥', () => {
    const low = buildTuningRecommendations({
      tuning: baseTuning,
      stats: null,
      disk: {
        path: '/data',
        totalBytes: 100 * GIB,
        freeBytes: GIB,
        freeRatio: 0.01,
      },
    });
    const ample = buildTuningRecommendations({
      tuning: { ...baseTuning, fileAllocation: 'none' },
      stats: null,
      disk: {
        path: '/data',
        totalBytes: 200 * GIB,
        freeBytes: 100 * GIB,
        freeRatio: 0.5,
      },
    });
    const lowFile = low.filter((item) => item.field === 'fileAllocation');
    const ampleFile = ample.filter((item) => item.field === 'fileAllocation');
    expect(lowFile).toHaveLength(1);
    expect(lowFile[0].recommendedValue).toBe('none');
    expect(ampleFile).toHaveLength(1);
    expect(ampleFile[0].recommendedValue).toBe('prealloc');
  });
});

describe('probeDiskSpace', () => {
  it('返回真实临时目录的磁盘空间', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-disk-probe-'));
    try {
      const snapshot = await probeDiskSpace(dir);
      expect(snapshot).not.toBeNull();
      expect(snapshot?.path).toBe(dir);
      expect(snapshot?.totalBytes).toBeGreaterThan(0);
      expect(snapshot?.freeBytes).toBeGreaterThanOrEqual(0);
      expect(snapshot?.freeRatio).toBeGreaterThanOrEqual(0);
      expect(snapshot?.freeRatio).toBeLessThanOrEqual(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it('目录不存在时返回 null', async () => {
    const missing = path.join(
      os.tmpdir(),
      `yuna-disk-missing-${Date.now()}-${Math.random()}`,
    );
    await expect(probeDiskSpace(missing)).resolves.toBeNull();
  });
});
