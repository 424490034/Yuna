/**
 * menuPlacement 单测：主菜单右/下翻转与滚动高度、子菜单左右翻转与纵向夹取。
 */
import { computeRootMenuPosition, computeSubMenuPosition } from '../menuPlacement';

/** 测试视口 */
const VIEWPORT = { width: 1920, height: 1080 };

describe('computeRootMenuPosition', () => {
  it('充足空间按点击点落位', () => {
    const pos = computeRootMenuPosition({ x: 400, y: 300, width: 180, height: 400, viewport: VIEWPORT });
    expect(pos.left).toBe(400);
    expect(pos.top).toBe(300);
    expect(pos.maxHeight).toBe(1080 - 300 - 8);
  });

  it('右/下越界时向内翻转', () => {
    const pos = computeRootMenuPosition({ x: 1900, y: 1060, width: 180, height: 400, viewport: VIEWPORT });
    expect(pos.left).toBe(1920 - 180 - 8);
    expect(pos.top).toBe(1060 - 400);
  });

  it('底部空间不足时给出滚动高度', () => {
    const pos = computeRootMenuPosition({ x: 100, y: 900, width: 180, height: 400, viewport: VIEWPORT });
    expect(pos.top).toBe(500);
    expect(pos.maxHeight).toBe(1080 - 500 - 8);
  });
});

describe('computeSubMenuPosition', () => {
  it('右侧空间足够时向右展开', () => {
    const pos = computeSubMenuPosition({
      anchor: { left: 400, right: 580, top: 200, bottom: 234 },
      width: 200,
      height: 300,
      viewport: VIEWPORT,
    });
    expect(pos.left).toBe(584);
    expect(pos.top).toBe(200);
  });

  it('右侧空间不足时翻到左侧', () => {
    const pos = computeSubMenuPosition({
      anchor: { left: 1700, right: 1880, top: 200, bottom: 234 },
      width: 200,
      height: 300,
      viewport: VIEWPORT,
    });
    expect(pos.left).toBe(1496);
  });

  it('纵向越界时夹取到视口内', () => {
    const pos = computeSubMenuPosition({
      anchor: { left: 400, right: 580, top: 1070, bottom: 1100 },
      width: 200,
      height: 300,
      viewport: VIEWPORT,
    });
    expect(pos.top).toBe(1080 - 300 - 8);
  });
});
