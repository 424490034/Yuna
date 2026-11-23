import {
  buildTaskTrackerApplyList,
  buildTaskTrackerPlan,
  buildTaskTrackerRows,
  flattenAnnounceList,
  normalizeTaskTrackerList,
  removeTaskTracker,
} from '../taskTrackerPlan';

describe('taskTrackerPlan', () => {
  it('展平 announceList 并去重', () => {
    expect(
      flattenAnnounceList([
        ['udp://a.example:80/announce', 'udp://b.example:80/announce'],
        ['udp://a.example:80/announce'],
      ]),
    ).toEqual([
      'udp://a.example:80/announce',
      'udp://b.example:80/announce',
    ]);
  });

  it('规范化列表时去除空白并保持顺序', () => {
    expect(
      normalizeTaskTrackerList([
        ' udp://a.example:80/announce ',
        'udp://a.example:80/announce',
        '',
        'udp://b.example:80/announce',
      ]),
    ).toEqual([
      'udp://a.example:80/announce',
      'udp://b.example:80/announce',
    ]);
  });

  it('合并全局 Tracker 并保护原始 announceList', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://native.example:80/announce'],
      effective: ['udp://native.example:80/announce'],
      globalEffective: [
        'udp://native.example:80/announce',
        'udp://global.example:80/announce',
      ],
      blacklist: [],
      isPrivate: false,
      privateKnown: true,
      isActive: true,
    });

    expect(plan.added).toEqual(['udp://global.example:80/announce']);
    expect(plan.removed).toEqual([]);
    expect(plan.retained).toEqual(['udp://native.example:80/announce']);
    expect(plan.nextTrackers).toEqual([
      'udp://native.example:80/announce',
      'udp://global.example:80/announce',
    ]);
    expect(plan.driftCount).toBe(1);
    expect(plan.requiresPause).toBe(true);
  });

  it('黑名单排除非原始 Tracker', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://native.example:80/announce'],
      effective: [
        'udp://native.example:80/announce',
        'udp://blocked.example:80/announce',
      ],
      globalEffective: ['udp://blocked.example:80/announce'],
      blacklist: ['udp://blocked.example:80/announce'],
      isPrivate: false,
      privateKnown: true,
      isActive: false,
    });

    expect(plan.excluded).toEqual(['udp://blocked.example:80/announce']);
    expect(plan.removed).toEqual(['udp://blocked.example:80/announce']);
    expect(plan.nextTrackers).toEqual(['udp://native.example:80/announce']);
    expect(plan.requiresPause).toBe(false);
  });

  it('原始 Tracker 即使进入黑名单也不会被移除', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://native.example:80/announce'],
      effective: ['udp://native.example:80/announce'],
      globalEffective: [],
      blacklist: ['udp://native.example:80/announce'],
      isPrivate: false,
      privateKnown: true,
      isActive: true,
    });

    expect(plan.removed).toEqual([]);
    expect(plan.nextTrackers).toEqual(['udp://native.example:80/announce']);
  });

  it('私有种子不合并全局 Tracker', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://private.example:80/announce'],
      effective: ['udp://private.example:80/announce'],
      globalEffective: ['udp://public.example:80/announce'],
      blacklist: [],
      isPrivate: true,
      privateKnown: true,
      isActive: true,
    });

    expect(plan.added).toEqual([]);
    expect(plan.nextTrackers).toEqual(['udp://private.example:80/announce']);
    expect(plan.driftCount).toBe(0);
    expect(plan.requiresPause).toBe(false);
  });

  it('按角色优先级生成展示行', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://native.example:80/announce'],
      effective: [
        'udp://native.example:80/announce',
        'udp://blocked.example:80/announce',
      ],
      globalEffective: ['udp://global.example:80/announce'],
      blacklist: ['udp://blocked.example:80/announce'],
      isPrivate: false,
      privateKnown: true,
      isActive: false,
    });

    expect(buildTaskTrackerRows(plan)).toEqual([
      {
        url: 'udp://native.example:80/announce',
        role: 'original',
        health: 'unknown',
        enabled: true,
      },
      {
        url: 'udp://blocked.example:80/announce',
        role: 'removed',
        health: 'unknown',
        enabled: false,
      },
      {
        url: 'udp://global.example:80/announce',
        role: 'added',
        health: 'unknown',
        enabled: true,
      },
    ]);
  });

  it('展示行合并健康状态', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://native.example:80/announce'],
      effective: ['udp://native.example:80/announce'],
      globalEffective: [],
      blacklist: [],
      isPrivate: false,
      privateKnown: true,
      isActive: false,
    });

    const rows = buildTaskTrackerRows(plan, {
      'udp://native.example:80/announce': { status: 'healthy' },
    });

    expect(rows[0].health).toBe('healthy');
    expect(rows[0].enabled).toBe(true);
  });

  it('移除单条 Tracker 时合并重复项', () => {
    expect(
      removeTaskTracker(
        [
          'udp://a.example:80/announce',
          'udp://b.example:80/announce',
          ' udp://a.example:80/announce ',
        ],
        'udp://a.example:80/announce',
      ),
    ).toEqual(['udp://b.example:80/announce']);
  });

  it('按计划顺序生成编辑后的应用列表', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://native.example:80/announce'],
      effective: ['udp://native.example:80/announce'],
      globalEffective: [
        'udp://global-a.example:80/announce',
        'udp://global-b.example:80/announce',
      ],
      blacklist: [],
      isPrivate: false,
      privateKnown: true,
      isActive: false,
    });

    expect(
      buildTaskTrackerApplyList(plan, [
        'udp://global-a.example:80/announce',
      ]),
    ).toEqual([
      'udp://native.example:80/announce',
      'udp://global-b.example:80/announce',
    ]);
  });

  it('全部移除后返回空应用列表', () => {
    const plan = buildTaskTrackerPlan({
      original: ['udp://native.example:80/announce'],
      effective: ['udp://native.example:80/announce'],
      globalEffective: [],
      blacklist: [],
      isPrivate: false,
      privateKnown: true,
      isActive: false,
    });

    expect(
      buildTaskTrackerApplyList(plan, ['udp://native.example:80/announce']),
    ).toEqual([]);
  });
});
