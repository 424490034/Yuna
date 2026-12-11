import {
  resolveGridColumns,
  splitIntoRows,
  ROW_ESTIMATE_HEIGHT,
} from '../gridLayout';

describe('resolveGridColumns antd 断点映射', () => {
  it('按宽度返回对应列数', () => {
    expect(resolveGridColumns(320)).toBe(1);
    expect(resolveGridColumns(575)).toBe(1);
    expect(resolveGridColumns(576)).toBe(2);
    expect(resolveGridColumns(767)).toBe(2);
    expect(resolveGridColumns(768)).toBe(3);
    expect(resolveGridColumns(991)).toBe(3);
    expect(resolveGridColumns(992)).toBe(4);
    expect(resolveGridColumns(1599)).toBe(4);
    expect(resolveGridColumns(1600)).toBe(6);
  });
});

describe('splitIntoRows 按列数切行', () => {
  it('空列表返回空数组', () => {
    expect(splitIntoRows([], 3)).toEqual([]);
  });

  it('整除时每行等长', () => {
    expect(splitIntoRows([1, 2, 3, 4, 5, 6], 3)).toEqual([
      [1, 2, 3],
      [4, 5, 6],
    ]);
  });

  it('不整除时末行保留剩余项', () => {
    expect(splitIntoRows([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });

  it('列数非法时按 1 列处理', () => {
    expect(splitIntoRows([1, 2], 0)).toEqual([[1], [2]]);
    expect(splitIntoRows([1, 2], -3)).toEqual([[1], [2]]);
  });
});

describe('ROW_ESTIMATE_HEIGHT 常量', () => {
  it('行高估算包含行间距', () => {
    expect(ROW_ESTIMATE_HEIGHT).toBe(324);
  });
});
