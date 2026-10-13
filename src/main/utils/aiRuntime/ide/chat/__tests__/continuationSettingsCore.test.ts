// info continuationSettingsCore 单测：默认开启 / 显式关闭 / maxRounds 解析与回退
import {
  DEFAULT_AUTO_CONTINUATION_MAX_ROUNDS,
  resolveAutoContinuationSettings,
} from '../continuationSettingsCore';

describe('resolveAutoContinuationSettings', () => {
  it('未设置 / 非对象 → 默认开启 + 3 轮', () => {
    expect(resolveAutoContinuationSettings(undefined)).toEqual({ enabled: true, maxRounds: 3 });
    expect(resolveAutoContinuationSettings(null)).toEqual({ enabled: true, maxRounds: 3 });
    expect(resolveAutoContinuationSettings(42)).toEqual({ enabled: true, maxRounds: 3 });
    expect(resolveAutoContinuationSettings([])).toEqual({ enabled: true, maxRounds: 3 });
  });

  it('显式 enabled:false 关闭；缺省或非法值视为开启', () => {
    expect(resolveAutoContinuationSettings({ enabled: false }).enabled).toBe(false);
    expect(resolveAutoContinuationSettings({ enabled: true }).enabled).toBe(true);
    expect(resolveAutoContinuationSettings({ enabled: 'no' }).enabled).toBe(true);
    expect(resolveAutoContinuationSettings({}).enabled).toBe(true);
  });

  it('maxRounds 有限正数取整，非法回退默认', () => {
    expect(resolveAutoContinuationSettings({ maxRounds: 5 }).maxRounds).toBe(5);
    expect(resolveAutoContinuationSettings({ maxRounds: 2.9 }).maxRounds).toBe(2);
    expect(resolveAutoContinuationSettings({ maxRounds: 0 }).maxRounds).toBe(
      DEFAULT_AUTO_CONTINUATION_MAX_ROUNDS,
    );
    expect(resolveAutoContinuationSettings({ maxRounds: -1 }).maxRounds).toBe(
      DEFAULT_AUTO_CONTINUATION_MAX_ROUNDS,
    );
    expect(resolveAutoContinuationSettings({ maxRounds: 'x' }).maxRounds).toBe(
      DEFAULT_AUTO_CONTINUATION_MAX_ROUNDS,
    );
  });
});
