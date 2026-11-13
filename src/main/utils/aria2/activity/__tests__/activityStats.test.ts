import {
  ACTIVITY_RETENTION_DAYS,
  MAX_ACTIVITY_DAYS,
  aggregateActivityDays,
  buildActivityDayBoundaries,
  buildActivitySnapshot,
  formatLocalDateKey,
  mapLegacyActivityAction,
} from '../activityStats';

describe('活动统计纯函数', () => {
  it('默认构建 371 天且日期连续', () => {
    const boundaries = buildActivityDayBoundaries(
      new Date(2026, 0, 10, 12).getTime(),
    );
    expect(boundaries).toHaveLength(ACTIVITY_RETENTION_DAYS);
    expect(boundaries[boundaries.length - 1].dateKey).toBe('2026-01-10');
    boundaries.forEach((boundary, index) => {
      if (index === 0) {
        return;
      }
      expect(boundary.fromMs).toBe(boundaries[index - 1].toMs);
      expect(boundary.toMs).toBeGreaterThan(boundary.fromMs);
    });
  });

  it('限制最大天数', () => {
    const boundaries = buildActivityDayBoundaries(Date.now(), 9999);
    expect(boundaries).toHaveLength(MAX_ACTIVITY_DAYS);
  });

  it('按日聚合提交、完成与恢复完成', () => {
    const boundaries = buildActivityDayBoundaries(
      new Date(2026, 4, 2, 12).getTime(),
      2,
    );
    const [yesterday, today] = boundaries;
    const days = aggregateActivityDays(boundaries, [
      {
        gid: 'g1',
        kind: 'submitted',
        occurredAt: yesterday.fromMs + 1,
        accuracy: 'exact',
      },
      {
        gid: 'g1',
        kind: 'download_completed',
        occurredAt: today.fromMs + 1,
        accuracy: 'exact',
      },
      {
        gid: 'g2',
        kind: 'download_completed',
        occurredAt: today.fromMs + 2,
        accuracy: 'recovered',
      },
    ]);

    expect(days[0]).toMatchObject({
      dateKey: yesterday.dateKey,
      submitted: 1,
      downloadCompleted: 0,
      recoveredDownloadCompleted: 0,
    });
    expect(days[1]).toMatchObject({
      dateKey: today.dateKey,
      submitted: 0,
      downloadCompleted: 2,
      recoveredDownloadCompleted: 1,
    });
  });

  it('忽略区间外事件', () => {
    const boundaries = buildActivityDayBoundaries(Date.now(), 1);
    const days = aggregateActivityDays(boundaries, [
      {
        gid: 'g1',
        kind: 'submitted',
        occurredAt: boundaries[0].fromMs - 1,
        accuracy: 'exact',
      },
    ]);
    expect(days[0].submitted).toBe(0);
  });

  it('构建包含代次与覆盖率的活动快照', () => {
    const now = new Date(2026, 4, 2, 12).getTime();
    const boundaries = buildActivityDayBoundaries(now, 1);
    const snapshot = buildActivitySnapshot({
      generation: 'gen-1',
      revision: 7,
      trackingStartedAt: boundaries[0].fromMs,
      coverageGapAt: now,
      boundaries,
      events: [],
    });

    expect(snapshot).toMatchObject({
      generation: 'gen-1',
      revision: 7,
      accuracy: 'exact',
      coverage: {
        trackingStartedAt: boundaries[0].fromMs,
        coverageGapAt: now,
      },
    });
    expect(snapshot.days).toHaveLength(1);
  });

  it('映射旧版活动动作', () => {
    expect(mapLegacyActivityAction('add')).toBe('submitted');
    expect(mapLegacyActivityAction('complete')).toBe('download_completed');
    expect(mapLegacyActivityAction('error')).toBeNull();
  });

  it('格式化本地日期键', () => {
    expect(formatLocalDateKey(new Date(2026, 0, 2, 23).getTime())).toBe(
      '2026-01-02',
    );
  });
});
