/** 会话水位线纯逻辑：默认五条、关注露出上限、展开与收起步长。 */
import {
  SESSION_WATERMARK_AUTO_MAX,
  baselineSessionWatermark,
  nextSessionWatermark,
  requiredSessionWatermark,
  sliceSessionRowsByWatermark,
} from '../sessionListWatermark';

/** 生成可按 id 引用的会话行。 */
function rows(count: number): Array<{ id: string }> {
  return Array.from({ length: count }, (_, index) => ({ id: `s${index + 1}` }));
}

describe('sessionListWatermark', () => {
  it('默认基线为 5 条，序列不足 5 条时仍为 5', () => {
    expect(baselineSessionWatermark(rows(20), null, new Set())).toBe(5);
    expect(baselineSessionWatermark(rows(3), null, new Set())).toBe(5);
  });

  it('当前与关注会话把水位线抬到最靠后的位置', () => {
    const list = rows(20);
    expect(requiredSessionWatermark(list, 's7', new Set(['s2']))).toBe(7);
    expect(baselineSessionWatermark(list, 's7', new Set(['s2']))).toBe(7);
    expect(requiredSessionWatermark(list, null, new Set(['s3', 's11']))).toBe(11);
  });

  it('关注只自动查看前 50 条，更靠后的关注会话不抬高自动水位', () => {
    const list = rows(SESSION_WATERMARK_AUTO_MAX + 10);
    expect(requiredSessionWatermark(list, 's55', new Set())).toBe(0);
    expect(requiredSessionWatermark(list, null, new Set(['s52']))).toBe(0);
    expect(requiredSessionWatermark(list, null, new Set(['s50']))).toBe(50);
  });

  it('按水位线切片并给出隐藏数量，Infinity 表示全部显示', () => {
    const list = rows(8);
    expect(sliceSessionRowsByWatermark(list, 5)).toEqual({
      rows: list.slice(0, 5),
      hiddenCount: 3,
    });
    expect(sliceSessionRowsByWatermark(list, 20)).toEqual({ rows: list, hiddenCount: 0 });
    expect(sliceSessionRowsByWatermark(list, Number.POSITIVE_INFINITY)).toEqual({
      rows: list,
      hiddenCount: 0,
    });
  });

  it('每次展开 5 条，剩余不超过 5 条时一次全部显示', () => {
    expect(nextSessionWatermark(5, 10)).toBe(10);
    expect(nextSessionWatermark(10, 2)).toBe(Number.POSITIVE_INFINITY);
    expect(nextSessionWatermark(5, 5)).toBe(Number.POSITIVE_INFINITY);
  });
});
