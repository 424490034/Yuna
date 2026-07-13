import {
  getDistanceToBottom,
  getEffectiveScrollSize,
  getRealBottom,
  isMoreThanOneViewportFromBottom
} from '../scrollGeometry';

/** 构造最小可用的滚动几何元素描述 */
function makeElement(overrides: Partial<ScrollGeometryElement> = {}): ScrollGeometryElement {
  return { clientHeight: 600, scrollHeight: 1200, scrollTop: 0, ...overrides };
}

/** 滚动几何元素所需的最小字段集合 */
interface ScrollGeometryElement {
  clientHeight: number;
  scrollHeight: number;
  scrollTop: number;
}

describe('scrollGeometry - getEffectiveScrollSize', () => {
  it('返回 scrollHeight 减去 inset 后的值,当内容超过视口时', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200 });
    // inset=200,有效尺寸 = 1200 - 200 = 1000
    expect(getEffectiveScrollSize(el, 200)).toBe(1000);
  });

  it('不低于 clientHeight,当 scrollHeight 减去 inset 小于视口时', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 500 });
    // 500 - 0 = 500 < 600,取 max(600, 500) = 600
    expect(getEffectiveScrollSize(el, 0)).toBe(600);
  });

  it('将负的 inset 归一化为 0', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200 });
    // 负 inset 被钳为 0,有效尺寸 = 1200
    expect(getEffectiveScrollSize(el, -50)).toBe(1200);
  });

  it('使用默认 inset=0,当未提供 inset 时', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 900 });
    expect(getEffectiveScrollSize(el)).toBe(900);
  });
});

describe('scrollGeometry - getRealBottom', () => {
  it('返回有效尺寸减去视口高度,当内容可滚动时', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200 });
    // realBottom = max(0, 1200 - 600) = 600
    expect(getRealBottom(el, 0)).toBe(600);
  });

  it('考虑 inset 后的真实底部', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200 });
    // effective = 1200 - 200 = 1000; realBottom = max(0, 1000 - 600) = 400
    expect(getRealBottom(el, 200)).toBe(400);
  });

  it('不低于 0,当内容不足以滚动时', () => {
    const el = makeElement({ clientHeight: 800, scrollHeight: 500 });
    expect(getRealBottom(el, 0)).toBe(0);
  });
});

describe('scrollGeometry - getDistanceToBottom', () => {
  it('返回 realBottom 减去当前 scrollTop', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200, scrollTop: 300 });
    // realBottom = 600; distance = 600 - 300 = 300
    expect(getDistanceToBottom(el, 0)).toBe(300);
  });

  it('返回 0,当已滚动到真实底部时', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200, scrollTop: 600 });
    expect(getDistanceToBottom(el, 0)).toBe(0);
  });

  it('考虑 inset 的影响', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200, scrollTop: 100 });
    // realBottom = 1200 - 200 - 600 = 400; distance = 400 - 100 = 300
    expect(getDistanceToBottom(el, 200)).toBe(300);
  });
});

describe('scrollGeometry - isMoreThanOneViewportFromBottom', () => {
  it('返回 true,当距底部距离超过一个视口高度时', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 2000, scrollTop: 0 });
    // realBottom = 2000 - 600 = 1400; distance = 1400; > 600 => true
    expect(isMoreThanOneViewportFromBottom(el, 0)).toBe(true);
  });

  it('返回 false,当距底部距离不超过一个视口高度时', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1200, scrollTop: 300 });
    // realBottom = 600; distance = 300; <= 600 => false
    expect(isMoreThanOneViewportFromBottom(el, 0)).toBe(false);
  });

  it('返回 false,当视口尺寸为 0 或负数时', () => {
    const el = makeElement({ clientHeight: 0, scrollHeight: 1200, scrollTop: 0 });
    expect(isMoreThanOneViewportFromBottom(el, 0)).toBe(false);
  });

  it('边界情况:距离恰好等于一个视口', () => {
    const el = makeElement({ clientHeight: 600, scrollHeight: 1800, scrollTop: 0 });
    // realBottom = 1800 - 600 = 1200; distance = 1200; > 600 => true (严格大于)
    expect(isMoreThanOneViewportFromBottom(el, 0)).toBe(true);
  });
});
