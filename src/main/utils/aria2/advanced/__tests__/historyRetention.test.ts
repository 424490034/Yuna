import {
  MAX_HISTORY_LIMIT,
  MIN_HISTORY_LIMIT,
  validateHistoryLimit,
} from '../historyRetention';

describe('validateHistoryLimit', () => {
  it('接受 -1 与合法记录数', () => {
    expect(validateHistoryLimit(-1)).toEqual({ ok: true, value: -1 });
    expect(validateHistoryLimit(0)).toEqual({ ok: true, value: 0 });
    expect(validateHistoryLimit(5000)).toEqual({ ok: true, value: 5000 });
    expect(validateHistoryLimit(MAX_HISTORY_LIMIT)).toEqual({
      ok: true,
      value: MAX_HISTORY_LIMIT,
    });
  });

  it('拒绝非整数、越界与非法类型', () => {
    expect(validateHistoryLimit(1.5).ok).toBe(false);
    expect(validateHistoryLimit(MIN_HISTORY_LIMIT - 1).ok).toBe(false);
    expect(validateHistoryLimit(MAX_HISTORY_LIMIT + 1).ok).toBe(false);
    expect(validateHistoryLimit('10').ok).toBe(false);
    expect(validateHistoryLimit(Number.NaN).ok).toBe(false);
    expect(validateHistoryLimit(null).ok).toBe(false);
  });
});
