import {
  computeVirtualWindow,
  isIndexVisible,
  resolveScrollTopForIndex,
} from '../virtualListWindow';

describe('computeVirtualWindow', () => {
  it('空列表不产生挂载窗口', () => {
    expect(
      computeVirtualWindow({
        itemCount: 0,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
        overscan: 5,
      }),
    ).toEqual({
      startIndex: 0,
      endIndex: 0,
      visibleCount: 20,
      totalHeight: 0,
      offsetTop: 0,
    });
  });

  it('少数据时只返回实际行数', () => {
    const windowRange = computeVirtualWindow({
      itemCount: 3,
      rowHeight: 36,
      viewportHeight: 500,
      scrollTop: 0,
      overscan: 5,
    });

    expect(windowRange.startIndex).toBe(0);
    expect(windowRange.endIndex).toBe(3);
    expect(windowRange.totalHeight).toBe(108);
    expect(windowRange.offsetTop).toBe(0);
  });

  it('万行列表只挂载可视窗口与预渲染行', () => {
    const windowRange = computeVirtualWindow({
      itemCount: 10000,
      rowHeight: 36,
      viewportHeight: 324,
      scrollTop: 0,
      overscan: 5,
    });

    expect(windowRange.startIndex).toBe(0);
    expect(windowRange.endIndex).toBe(20);
    expect(windowRange.totalHeight).toBe(360000);
  });

  it('滚动后窗口起点前移并保持固定挂载量', () => {
    const windowRange = computeVirtualWindow({
      itemCount: 10000,
      rowHeight: 36,
      viewportHeight: 324,
      scrollTop: 360,
      overscan: 5,
    });

    expect(windowRange.startIndex).toBe(5);
    expect(windowRange.endIndex).toBe(25);
    expect(windowRange.offsetTop).toBe(180);
  });

  it('滚动到底部时窗口不超过数据总量', () => {
    const windowRange = computeVirtualWindow({
      itemCount: 10000,
      rowHeight: 36,
      viewportHeight: 324,
      scrollTop: 360000,
      overscan: 5,
    });

    expect(windowRange.startIndex).toBe(9995);
    expect(windowRange.endIndex).toBe(10000);
  });

  it('非法行高退化为 1 像素且不出现负数窗口', () => {
    const windowRange = computeVirtualWindow({
      itemCount: 3,
      rowHeight: 0,
      viewportHeight: 10,
      scrollTop: 0,
      overscan: 0,
    });

    expect(windowRange.startIndex).toBe(0);
    expect(windowRange.endIndex).toBe(3);
    expect(windowRange.totalHeight).toBe(3);
  });

  it('表头高度参与首行换算并计入顶部偏移', () => {
    const windowRange = computeVirtualWindow({
      itemCount: 1000,
      rowHeight: 36,
      viewportHeight: 324,
      scrollTop: 360,
      headerHeight: 36,
      overscan: 5,
    });

    expect(windowRange.startIndex).toBe(4);
    expect(windowRange.endIndex).toBe(24);
    expect(windowRange.visibleCount).toBe(20);
    expect(windowRange.offsetTop).toBe(180);
  });

  it('滚动不足表头高度时首行从 0 开始', () => {
    const windowRange = computeVirtualWindow({
      itemCount: 1000,
      rowHeight: 36,
      viewportHeight: 324,
      scrollTop: 35,
      headerHeight: 36,
      overscan: 0,
    });

    expect(windowRange.startIndex).toBe(0);
  });
});

describe('resolveScrollTopForIndex', () => {
  it('目标在视口下方时滚动到目标底部可见', () => {
    expect(
      resolveScrollTopForIndex({
        index: 50,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
      }),
    ).toBe(1512);
  });

  it('目标完整可见时保持当前滚动位置', () => {
    expect(
      resolveScrollTopForIndex({
        index: 50,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 1800,
      }),
    ).toBeNull();
  });

  it('目标在视口上方时向上回滚', () => {
    expect(
      resolveScrollTopForIndex({
        index: 2,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 1800,
      }),
    ).toBe(72);
  });

  it('末行定位不超过最大滚动偏移', () => {
    expect(
      resolveScrollTopForIndex({
        index: 99,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
      }),
    ).toBe(3276);
  });

  it('万行列表末行定位保持最后一行可见', () => {
    expect(
      resolveScrollTopForIndex({
        index: 9999,
        itemCount: 10000,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
      }),
    ).toBe(359676);
  });

  it('表头高度参与下方目标行定位', () => {
    expect(
      resolveScrollTopForIndex({
        index: 50,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
        headerHeight: 36,
      }),
    ).toBe(1548);
  });

  it('表头高度参与上方目标行定位', () => {
    expect(
      resolveScrollTopForIndex({
        index: 2,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 1800,
        headerHeight: 36,
      }),
    ).toBe(72);
  });

  it('表头下目标行已完整可见时保持当前滚动位置', () => {
    expect(
      resolveScrollTopForIndex({
        index: 3,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
        headerHeight: 36,
      }),
    ).toBeNull();
    expect(
      resolveScrollTopForIndex({
        index: 7,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
        headerHeight: 36,
      }),
    ).toBeNull();
  });

  it('表头下首行滚动对齐到表头底部', () => {
    expect(
      resolveScrollTopForIndex({
        index: 8,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
        headerHeight: 36,
      }),
    ).toBe(36);
  });

  it('越界索引不触发滚动', () => {
    expect(
      resolveScrollTopForIndex({
        index: -1,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
      }),
    ).toBeNull();
    expect(
      resolveScrollTopForIndex({
        index: 100,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
      }),
    ).toBeNull();
  });
});

describe('isIndexVisible', () => {
  it('根据滚动位置判断目标是否完整可见', () => {
    expect(
      isIndexVisible({
        index: 0,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
      }),
    ).toBe(true);
    expect(
      isIndexVisible({
        index: 10,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
      }),
    ).toBe(false);
    expect(
      isIndexVisible({
        index: 10,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 360,
      }),
    ).toBe(true);
  });

  it('表头高度参与目标行可见性判断', () => {
    expect(
      isIndexVisible({
        index: 7,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
        headerHeight: 36,
      }),
    ).toBe(true);
    expect(
      isIndexVisible({
        index: 8,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 0,
        headerHeight: 36,
      }),
    ).toBe(false);
    expect(
      isIndexVisible({
        index: 8,
        itemCount: 100,
        rowHeight: 36,
        viewportHeight: 324,
        scrollTop: 36,
        headerHeight: 36,
      }),
    ).toBe(true);
  });
});
