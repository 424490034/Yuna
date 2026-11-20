/**
 * 会话置顶纯逻辑测试：归一化、增删与稳定分区。
 */
import {
  MAX_PINNED_SESSION_ID_CHARS,
  MAX_PINNED_SESSIONS,
  applySessionPin,
  normalizePinnedSessionIds,
  sortPinnedFirst,
} from '../sessionPinCore';

describe('sessionPinCore', () => {
  it('归一化置顶标识：去空白、去重、限长并保留声明顺序', () => {
    const overlong = 'x'.repeat(MAX_PINNED_SESSION_ID_CHARS + 1);
    expect(normalizePinnedSessionIds([' b ', 'a', 'b', '', 42, overlong])).toEqual(['b', 'a']);
    expect(normalizePinnedSessionIds('a')).toEqual([]);
    expect(normalizePinnedSessionIds(null)).toEqual([]);
  });

  it('置顶标识数量按上限截断', () => {
    const ids = Array.from({ length: MAX_PINNED_SESSIONS + 5 }, (_, index) => `t${index}`);
    expect(normalizePinnedSessionIds(ids)).toHaveLength(MAX_PINNED_SESSIONS);
  });

  it('设置与取消置顶幂等且保留其余顺序', () => {
    expect(applySessionPin(['a', 'b'], 'c', true)).toEqual(['c', 'a', 'b']);
    expect(applySessionPin(['a', 'b'], 'a', true)).toEqual(['a', 'b']);
    expect(applySessionPin(['a', 'b'], 'a', false)).toEqual(['b']);
    expect(applySessionPin(['a', 'b'], 'z', false)).toEqual(['a', 'b']);
    expect(applySessionPin(['a', 'b'], '   ', true)).toEqual(['a', 'b']);
  });

  it('稳定分区：置顶行按原顺序在前，未知置顶标识无副作用', () => {
    const rows = [{ id: 'newest' }, { id: 'pinned-old' }, { id: 'middle' }];
    const sorted = sortPinnedFirst(rows, new Set(['pinned-old', 'deleted']));
    expect(sorted.map((row) => row.id)).toEqual(['pinned-old', 'newest', 'middle']);
    expect(sortPinnedFirst(rows, new Set()).map((row) => row.id)).toEqual([
      'newest',
      'pinned-old',
      'middle',
    ]);
  });
});
