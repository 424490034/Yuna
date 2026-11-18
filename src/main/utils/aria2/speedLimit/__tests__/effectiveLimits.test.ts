import {
  computeEffectiveLimits,
  minCap,
  withinWindow,
} from '../effectiveLimits';
import { normalizeSpeedLimitSettings } from '../settings';
import type { SpeedLimitSettings } from '../types';

/**
 * 创建设置
 * @param patch 覆盖字段
 * @returns 设置
 */
const createSettings = (
  patch: Partial<SpeedLimitSettings> = {},
): SpeedLimitSettings =>
  normalizeSpeedLimitSettings({
    base: { download: 0, upload: 0 },
    alt: { download: 512, upload: 64 },
    turtle: 'off',
    ...patch,
  });

describe('minCap', () => {
  it('忽略 0 并取最小非零值', () => {
    expect(minCap([0, 100, 50])).toBe(50);
    expect(minCap([0, 0])).toBe(0);
  });
});

describe('withinWindow', () => {
  it('支持普通与跨午夜时段', () => {
    const schedule = {
      enabled: true,
      from: '09:00',
      to: '12:00',
      days: [] as number[],
    };
    expect(withinWindow(new Date(2026, 0, 5, 10, 0), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 5, 12, 0), schedule)).toBe(false);
    expect(
      withinWindow(new Date(2026, 0, 5, 1, 0), {
        ...schedule,
        from: '23:00',
        to: '07:00',
      }),
    ).toBe(true);
  });

  it('普通时段按开始闭区间、结束开区间判定', () => {
    const schedule = {
      enabled: true,
      from: '09:00',
      to: '12:00',
      days: [] as number[],
    };
    expect(withinWindow(new Date(2026, 0, 5, 9, 0), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 5, 11, 59), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 5, 8, 59), schedule)).toBe(false);
    expect(withinWindow(new Date(2026, 0, 5, 12, 1), schedule)).toBe(false);
  });

  it('跨午夜时段覆盖午夜两侧且不包含结束时刻', () => {
    const schedule = {
      enabled: true,
      from: '23:00',
      to: '07:00',
      days: [] as number[],
    };
    expect(withinWindow(new Date(2026, 0, 5, 23, 0), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 5, 23, 59), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 6, 0, 0), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 6, 6, 59), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 6, 7, 0), schedule)).toBe(false);
    expect(withinWindow(new Date(2026, 0, 5, 22, 59), schedule)).toBe(false);
    expect(withinWindow(new Date(2026, 0, 6, 12, 0), schedule)).toBe(false);
  });

  it('按星期过滤', () => {
    const schedule = {
      enabled: true,
      from: '00:00',
      to: '23:59',
      days: [1],
    };
    expect(withinWindow(new Date(2026, 0, 5, 10, 0), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 6, 10, 0), schedule)).toBe(false);
  });

  it('跨午夜时凌晨部分归属开始日，星期过滤按开始日判断', () => {
    const schedule = {
      enabled: true,
      from: '23:00',
      to: '07:00',
      days: [1],
    };
    expect(withinWindow(new Date(2026, 0, 5, 23, 30), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 6, 2, 0), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 6, 7, 0), schedule)).toBe(false);
    expect(withinWindow(new Date(2026, 0, 6, 23, 30), schedule)).toBe(false);
    expect(withinWindow(new Date(2026, 0, 5, 2, 0), schedule)).toBe(false);
  });

  it('空星期表示每天生效', () => {
    const schedule = {
      enabled: true,
      from: '23:00',
      to: '07:00',
      days: [] as number[],
    };
    expect(withinWindow(new Date(2026, 0, 5, 23, 30), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 6, 2, 0), schedule)).toBe(true);
    expect(withinWindow(new Date(2026, 0, 11, 2, 0), schedule)).toBe(true);
  });

  it('非法时钟不命中窗口，开始非法时也不会误判凌晨生效', () => {
    const base = { enabled: true, from: '23:00', to: '07:00', days: [] };
    const invalidClocks = ['', '7:00', '24:00', '23:60', '23-00', 'ab:cd'];
    for (const from of invalidClocks) {
      expect(
        withinWindow(new Date(2026, 0, 6, 2, 0), { ...base, from }),
      ).toBe(false);
    }
    for (const to of invalidClocks) {
      expect(
        withinWindow(new Date(2026, 0, 5, 23, 30), { ...base, to }),
      ).toBe(false);
    }
    expect(
      withinWindow(new Date(2026, 0, 5, 10, 0), { ...base, from: '10:00', to: '10:00' }),
    ).toBe(false);
  });
});

describe('computeEffectiveLimits', () => {
  it('off 使用常规档位', () => {
    expect(
      computeEffectiveLimits(
        createSettings({ base: { download: 100, upload: 10 } }),
        { now: new Date(), videoAppRunning: false },
      ),
    ).toEqual({ download: 100, upload: 10 });
  });

  it('on 使用低速档位并继承空值', () => {
    expect(
      computeEffectiveLimits(
        createSettings({
          turtle: 'on',
          base: { download: 100, upload: 10 },
          alt: { download: 0, upload: 5 },
        }),
        { now: new Date(), videoAppRunning: false },
      ),
    ).toEqual({ download: 100, upload: 5 });
  });

  it('auto 日程命中时使用低速档位', () => {
    const settings = createSettings({
      turtle: 'auto',
      base: { download: 1000, upload: 100 },
      alt: { download: 500, upload: 50 },
      auto: {
        schedule: {
          enabled: true,
          from: '00:00',
          to: '23:59',
          days: [],
        },
        videoApp: { enabled: false, processNames: [] },
        adaptive: {
          enabled: false,
          linkDown: 0,
          linkUp: 0,
          headroomPercent: 80,
          speedTest: {
            providers: [],
            selectedProviderId: '',
            concurrency: 4,
            maxDurationSec: 10,
            maxDataMB: 1024,
          },
        },
      },
    });
    expect(
      computeEffectiveLimits(settings, {
        now: new Date(2026, 0, 5, 10, 0),
        videoAppRunning: false,
      }),
    ).toEqual({ download: 500, upload: 50 });
  });

  it('auto 自适应取容量与预留比例的最小值', () => {
    const settings = createSettings({
      turtle: 'auto',
      base: { download: 1000, upload: 100 },
      alt: { download: 500, upload: 50 },
      auto: {
        schedule: {
          enabled: false,
          from: '23:00',
          to: '07:00',
          days: [],
        },
        videoApp: { enabled: false, processNames: [] },
        adaptive: {
          enabled: true,
          linkDown: 400,
          linkUp: 40,
          headroomPercent: 50,
          speedTest: {
            providers: [],
            selectedProviderId: '',
            concurrency: 4,
            maxDurationSec: 10,
            maxDataMB: 1024,
          },
        },
      },
    });
    expect(
      computeEffectiveLimits(settings, {
        now: new Date(2026, 0, 5, 10, 0),
        videoAppRunning: false,
      }),
    ).toEqual({ download: 200, upload: 20 });
  });
});
