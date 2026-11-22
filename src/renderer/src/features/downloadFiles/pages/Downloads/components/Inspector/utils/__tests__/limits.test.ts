import { limitSlice } from '../limits';

describe('limitSlice', () => {
  it('空列表返回空切片', () => {
    expect(limitSlice([], 100)).toEqual({
      items: [],
      total: 0,
      hasMore: false,
      remaining: 0,
      limit: 0,
    });
  });

  it('少数据时全部返回', () => {
    expect(limitSlice(['a', 'b'], 100)).toEqual({
      items: ['a', 'b'],
      total: 2,
      hasMore: false,
      remaining: 0,
      limit: 2,
    });
  });

  it('大数据按上限截取并标记剩余数量', () => {
    const items = Array.from({ length: 250 }, (_unused, index) => index);

    expect(limitSlice(items, 100)).toEqual({
      items: items.slice(0, 100),
      total: 250,
      hasMore: true,
      remaining: 150,
      limit: 100,
    });
  });

  it('非法上限退化为空切片', () => {
    const result = limitSlice([1, 2, 3], Number.NaN);

    expect(result.items).toEqual([]);
    expect(result.hasMore).toBe(true);
    expect(result.remaining).toBe(3);
  });
});
