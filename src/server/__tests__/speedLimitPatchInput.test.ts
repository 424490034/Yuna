/**
 * @jest-environment node
 */
import { HttpError } from '../core/errors';
import { readSpeedLimitPatch } from '../core/speedLimit';

describe('限速补丁参数校验', () => {
  it('接受合法日程并保留未提交字段为空', () => {
    const patch = readSpeedLimitPatch({
      auto: {
        schedule: {
          enabled: true,
          from: '23:00',
          to: '07:00',
          days: [],
        },
      },
    });

    expect(patch.auto?.schedule).toEqual({
      enabled: true,
      from: '23:00',
      to: '07:00',
      days: [],
    });
    expect(patch.base).toBeUndefined();
    expect(patch.alt).toBeUndefined();
    expect(patch.turtle).toBeUndefined();
  });

  it('局部日程补丁不填充其他字段', () => {
    const patch = readSpeedLimitPatch({
      auto: { schedule: { enabled: false } },
    });

    expect(patch.auto?.schedule).toEqual({ enabled: false });
    expect(patch.auto?.videoApp).toBeUndefined();
    expect(patch.auto?.adaptive).toBeUndefined();
  });

  it('拒绝非法时钟格式与越界数值', () => {
    const invalidClocks = ['24:00', '7:00', '07:60', '07-00', ''];
    for (const from of invalidClocks) {
      expect(() =>
        readSpeedLimitPatch({ auto: { schedule: { from } } }),
      ).toThrow(HttpError);
    }

    expect(() =>
      readSpeedLimitPatch({ auto: { schedule: { days: [7] } } }),
    ).toThrow(HttpError);
    expect(() =>
      readSpeedLimitPatch({ auto: { schedule: { days: [1.5] } } }),
    ).toThrow(HttpError);
    expect(() =>
      readSpeedLimitPatch({ auto: { schedule: { days: ['1'] } } }),
    ).toThrow(HttpError);
    expect(() => readSpeedLimitPatch({ base: { download: -1 } })).toThrow(
      HttpError,
    );
    expect(() => readSpeedLimitPatch({ turtle: 'turbo' })).toThrow(HttpError);
  });

  it('速率向下取整并接受 0', () => {
    const patch = readSpeedLimitPatch({
      base: { download: 1024.9, upload: 0 },
    });

    expect(patch.base).toEqual({ download: 1024, upload: 0 });
  });
});
