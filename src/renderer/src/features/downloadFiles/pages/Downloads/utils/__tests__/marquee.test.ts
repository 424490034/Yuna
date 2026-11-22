import {
  createMarqueeRect,
  resolveMarqueeRowRange,
  type MarqueeRowRangeInput,
} from '../marquee';

/** 默认几何参数 */
const BASE: MarqueeRowRangeInput = {
  rect: { left: 0, top: 0, right: 100, bottom: 100 },
  scrollTop: 0,
  scrollLeft: 0,
  headerHeight: 36,
  rowHeight: 36,
  itemCount: 10,
  viewportHeight: 360,
  contentWidth: 600,
};

describe('createMarqueeRect', () => {
  it('反向拖动时生成规范矩形', () => {
    expect(
      createMarqueeRect({ x: 120, y: 90 }, { x: 20, y: 10 }),
    ).toEqual({ left: 20, top: 10, right: 120, bottom: 90 });
  });

  it('相同起止点生成零面积矩形', () => {
    expect(createMarqueeRect({ x: 10, y: 20 }, { x: 10, y: 20 })).toEqual({
      left: 10,
      top: 20,
      right: 10,
      bottom: 20,
    });
  });
});

describe('resolveMarqueeRowRange', () => {
  it('无滚动时按行高换算相交行', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 40, right: 100, bottom: 110 },
    });

    expect(range).toEqual({ startIndex: 0, endIndex: 3 });
  });

  it('精确命中单行时只包含该行', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 72, right: 100, bottom: 108 },
    });

    expect(range).toEqual({ startIndex: 1, endIndex: 2 });
  });

  it('粘性表头区域不参与选择', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 0, right: 100, bottom: 40 },
    });

    expect(range).toEqual({ startIndex: 0, endIndex: 1 });
  });

  it('叠加 scrollTop 后命中对应虚拟行', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 36, right: 100, bottom: 72 },
      scrollTop: 360,
      itemCount: 1000,
    });

    expect(range).toEqual({ startIndex: 10, endIndex: 11 });
  });

  it('相邻边界严格不相交，避免多选一行', () => {
    const above = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 71, right: 100, bottom: 72 },
    });
    const below = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 72, right: 100, bottom: 73 },
    });

    expect(above).toEqual({ startIndex: 0, endIndex: 1 });
    expect(below).toEqual({ startIndex: 1, endIndex: 2 });
  });

  it('超出数据量时收敛到最后一行', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 36, right: 100, bottom: 360 },
      itemCount: 3,
    });

    expect(range).toEqual({ startIndex: 0, endIndex: 3 });
  });

  it('可视区域之外的矩形不产生命中', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 0, right: 100, bottom: 10 },
    });

    expect(range).toEqual({ startIndex: 0, endIndex: 0 });
  });

  it('横向滚出内容范围时不命中', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 80, top: 40, right: 100, bottom: 110 },
      scrollLeft: 600,
    });

    expect(range).toEqual({ startIndex: 0, endIndex: 0 });
  });

  it('冻结列区域的矩形仍按行命中', () => {
    const range = resolveMarqueeRowRange({
      ...BASE,
      rect: { left: 0, top: 40, right: 30, bottom: 110 },
      scrollLeft: 200,
    });

    expect(range).toEqual({ startIndex: 0, endIndex: 3 });
  });

  it('空数据或零面积矩形不产生命中', () => {
    expect(
      resolveMarqueeRowRange({
        ...BASE,
        rect: { left: 0, top: 40, right: 100, bottom: 40 },
      }),
    ).toEqual({ startIndex: 0, endIndex: 0 });
    expect(
      resolveMarqueeRowRange({
        ...BASE,
        itemCount: 0,
      }),
    ).toEqual({ startIndex: 0, endIndex: 0 });
  });
});
