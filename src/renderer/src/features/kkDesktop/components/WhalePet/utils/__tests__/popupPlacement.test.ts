/**
 * popupPlacement 单测：宠物附近弹层按空间选边、全向不足时兜底夹取。
 */
import { computePetPopupPosition } from '../popupPlacement';

/** 测试视口 */
const VIEWPORT = { width: 1920, height: 1080 };

describe('computePetPopupPosition', () => {
  it('头顶空间足够时显示在宠物上方', () => {
    const pos = computePetPopupPosition({
      pet: { x: 830, y: 700, size: 260 },
      size: { width: 300, height: 120 },
      viewport: VIEWPORT,
    });
    expect(pos.side).toBe('top');
    expect(pos.top + 120).toBe(700 - 8);
  });

  it('头顶不足且右侧充足时显示在右侧', () => {
    const pos = computePetPopupPosition({
      pet: { x: 100, y: 8, size: 260 },
      size: { width: 300, height: 120 },
      viewport: VIEWPORT,
    });
    expect(pos.side).toBe('right');
    expect(pos.left).toBe(100 + 260 + 8);
  });

  it('右侧不足时选择左侧', () => {
    const pos = computePetPopupPosition({
      pet: { x: 1650, y: 8, size: 260 },
      size: { width: 300, height: 120 },
      viewport: VIEWPORT,
    });
    expect(pos.side).toBe('left');
    expect(pos.left + 300).toBe(1650 - 8);
  });

  it('全向放不下时夹取到视口内', () => {
    const pos = computePetPopupPosition({
      pet: { x: 700, y: 400, size: 500 },
      size: { width: 600, height: 500 },
      viewport: { width: 1200, height: 800 },
    });
    expect(pos.left).toBeGreaterThanOrEqual(8);
    expect(pos.top).toBeGreaterThanOrEqual(8);
    expect(pos.left + 600).toBeLessThanOrEqual(1200 - 8);
    expect(pos.top + 500).toBeLessThanOrEqual(800 - 8);
  });
});
