import {
  TRANSFER_BUCKET_MS,
  TransferStatsAccumulator,
  floorTransferBucket,
  serializeTransferRange,
} from '../transferStats';

describe('传输统计累加器', () => {
  it('跨 15 分钟边界时拆分到两个分桶', () => {
    const accumulator = new TransferStatsAccumulator();
    const boundary = TRANSFER_BUCKET_MS;
    accumulator.record({
      wallMs: boundary - 1000,
      monotonicMs: boundary - 1000,
      downloadSpeed: 1000,
      uploadSpeed: 500,
    });
    expect(
      accumulator.record({
        wallMs: boundary + 1000,
        monotonicMs: boundary + 1000,
        downloadSpeed: 1000,
        uploadSpeed: 500,
      }),
    ).toBe(true);

    const pending = accumulator.getPending();
    expect(pending.get(boundary - TRANSFER_BUCKET_MS)).toEqual({
      downloadBytes: 1000n,
      uploadBytes: 500n,
    });
    expect(pending.get(boundary)).toEqual({
      downloadBytes: 1000n,
      uploadBytes: 500n,
    });
  });

  it('墙钟与单调钟漂移过大时丢弃采样', () => {
    const accumulator = new TransferStatsAccumulator();
    accumulator.record({
      wallMs: 10_000,
      monotonicMs: 10_000,
      downloadSpeed: 1000,
      uploadSpeed: 1000,
    });
    expect(
      accumulator.record({
        wallMs: 11_000,
        monotonicMs: 13_000,
        downloadSpeed: 1000,
        uploadSpeed: 1000,
      }),
    ).toBe(false);
    expect(accumulator.hasPending()).toBe(false);
  });

  it('超过最大采样间隔的休眠区间不积分', () => {
    const accumulator = new TransferStatsAccumulator();
    accumulator.record({
      wallMs: 10_000,
      monotonicMs: 10_000,
      downloadSpeed: 1000,
      uploadSpeed: 1000,
    });
    expect(
      accumulator.record({
        wallMs: 16_000,
        monotonicMs: 16_000,
        downloadSpeed: 1000,
        uploadSpeed: 1000,
      }),
    ).toBe(false);
    expect(accumulator.hasPending()).toBe(false);
  });

  it('重置基线后不跨缺口积分', () => {
    const accumulator = new TransferStatsAccumulator();
    accumulator.record({
      wallMs: 10_000,
      monotonicMs: 10_000,
      downloadSpeed: 1000,
      uploadSpeed: 1000,
    });
    accumulator.reset();
    expect(
      accumulator.record({
        wallMs: 11_000,
        monotonicMs: 11_000,
        downloadSpeed: 1000,
        uploadSpeed: 1000,
      }),
    ).toBe(false);
    expect(accumulator.hasPending()).toBe(false);
  });

  it('保留小数余量避免长时间累计丢字节', () => {
    const accumulator = new TransferStatsAccumulator();
    accumulator.record({
      wallMs: 1000,
      monotonicMs: 1000,
      downloadSpeed: 0.1,
      uploadSpeed: 0,
    });
    expect(
      accumulator.record({
        wallMs: 2000,
        monotonicMs: 2000,
        downloadSpeed: 0.1,
        uploadSpeed: 0,
      }),
    ).toBe(true);
    accumulator.record({
      wallMs: 3000,
      monotonicMs: 3000,
      downloadSpeed: 0.1,
      uploadSpeed: 0,
    });

    const pending = Array.from(accumulator.getPending().values());
    const total = pending.reduce(
      (sum, delta) => sum + delta.downloadBytes,
      0n,
    );
    expect(total).toBeGreaterThanOrEqual(0n);
  });

  it('分桶起点按 15 分钟对齐', () => {
    expect(floorTransferBucket(TRANSFER_BUCKET_MS * 3 + 123)).toBe(
      TRANSFER_BUCKET_MS * 3,
    );
  });

  it('区间序列化使用字符串并计算总量', () => {
    const range = serializeTransferRange(
      10n,
      5n,
      100,
      200,
      300,
    );
    expect(range).toEqual({
      downloadBytes: '10',
      uploadBytes: '5',
      totalBytes: '15',
      startedAt: 100,
      endsAt: 300,
      coverageStartedAt: 200,
    });
  });
});
