/**
 * 上下文分解分摊核测试：按 usage 锚定总量分摊类目 + 偏差阈值判定
 */
import {
  allocateContextCategories,
  isContextBreakdownDriftOverThreshold,
} from '../contextReportCore';

describe('allocateContextCategories', () => {
  it('按本地估算占比分摊且合计恒等于总量', () => {
    const allocated = allocateContextCategories({
      total: 25,
      categories: [
        { label: 'System', tokens: 10 },
        { label: 'Tools', tokens: 10 },
        { label: 'History', tokens: 10 },
      ],
    });
    expect(allocated.reduce((sum, category) => sum + category.tokens, 0)).toBe(25);
  });

  it('分摊余数归入最大本地估算类目', () => {
    const allocated = allocateContextCategories({
      total: 21,
      categories: [
        { label: 'System', tokens: 1 },
        { label: 'Tools', tokens: 1 },
        { label: 'History', tokens: 8 },
      ],
    });
    expect(allocated.map((category) => category.tokens)).toEqual([2, 2, 17]);
  });

  it('本地估算全为零时总量归入首类目（system）', () => {
    const allocated = allocateContextCategories({
      total: 500,
      categories: [
        { label: 'System', tokens: 0 },
        { label: 'Tools', tokens: 0 },
        { label: 'History', tokens: 0 },
      ],
    });
    expect(allocated.map((category) => category.tokens)).toEqual([500, 0, 0]);
  });

  it('总量为零时类目全部归零', () => {
    const allocated = allocateContextCategories({
      total: 0,
      categories: [
        { label: 'System', tokens: 30 },
        { label: 'History', tokens: 70 },
      ],
    });
    expect(allocated.map((category) => category.tokens)).toEqual([0, 0]);
  });

  it('负值本地估算归零且不参与占比', () => {
    const allocated = allocateContextCategories({
      total: 10,
      categories: [
        { label: 'System', tokens: -5 },
        { label: 'History', tokens: 10 },
      ],
    });
    expect(allocated.map((category) => category.tokens)).toEqual([0, 10]);
  });
});

describe('isContextBreakdownDriftOverThreshold', () => {
  it('合计与总量一致时不超阈', () => {
    expect(isContextBreakdownDriftOverThreshold(510, 510)).toBe(false);
  });

  it('小偏差（绝对下限内）不超阈', () => {
    expect(isContextBreakdownDriftOverThreshold(150, 100)).toBe(false);
  });

  it('偏差超相对阈值（10%）且过绝对下限时超阈', () => {
    expect(isContextBreakdownDriftOverThreshold(170, 100)).toBe(true);
  });

  it('大基数按相对阈值判定', () => {
    expect(isContextBreakdownDriftOverThreshold(11500, 10000)).toBe(true);
    expect(isContextBreakdownDriftOverThreshold(10500, 10000)).toBe(false);
  });

  it('总量为零而本地合计可观时超阈', () => {
    expect(isContextBreakdownDriftOverThreshold(100, 0)).toBe(true);
    expect(isContextBreakdownDriftOverThreshold(0, 0)).toBe(false);
  });
});
