import {
  clampPetPosition,
  detectEdgeSide,
  pickRoamTarget,
  VIEWPORT_PADDING_PX,
  EDGE_SNAP_PX,
} from '../roam';

/** 固定视口尺寸（1920×1080） */
const setViewport = (width: number, height: number): void => {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: height, configurable: true });
};

describe('pickRoamTarget', () => {
  beforeEach(() => setViewport(1920, 1080));

  it('目标点落在视口可用范围内（留出边距与宠物尺寸）', () => {
    for (let i = 0; i < 50; i += 1) {
      const target = pickRoamTarget(260);
      expect(target.x).toBeGreaterThanOrEqual(VIEWPORT_PADDING_PX);
      expect(target.y).toBeGreaterThanOrEqual(VIEWPORT_PADDING_PX);
      expect(target.x).toBeLessThanOrEqual(1920 - 260 - VIEWPORT_PADDING_PX);
      expect(target.y).toBeLessThanOrEqual(1080 - 260 - VIEWPORT_PADDING_PX);
    }
  });

  it('视口小于宠物时收敛到边距点', () => {
    setViewport(100, 100);
    const target = pickRoamTarget(260);
    expect(target.x).toBe(VIEWPORT_PADDING_PX);
    expect(target.y).toBe(VIEWPORT_PADDING_PX);
  });
});

describe('clampPetPosition', () => {
  beforeEach(() => setViewport(1920, 1080));

  it('超界坐标被夹取到右/下边界内', () => {
    const clamped = clampPetPosition(99999, 99999, 260);
    expect(clamped.x).toBe(1920 - 260 - VIEWPORT_PADDING_PX);
    expect(clamped.y).toBe(1080 - 260 - VIEWPORT_PADDING_PX);
  });

  it('负坐标被夹取到边距点', () => {
    const clamped = clampPetPosition(-500, -500, 260);
    expect(clamped.x).toBe(VIEWPORT_PADDING_PX);
    expect(clamped.y).toBe(VIEWPORT_PADDING_PX);
  });

  it('范围内坐标保持不变', () => {
    const clamped = clampPetPosition(300, 200, 260);
    expect(clamped).toEqual({ x: 300, y: 200 });
  });
});

describe('detectEdgeSide', () => {
  beforeEach(() => setViewport(1920, 1080));

  it('左缘 24px 内判定为 left', () => {
    expect(detectEdgeSide(VIEWPORT_PADDING_PX + EDGE_SNAP_PX - 1, 260)).toBe('left');
  });

  it('右缘 24px 内判定为 right', () => {
    const nearRight = 1920 - VIEWPORT_PADDING_PX - 260 - (EDGE_SNAP_PX - 1);
    expect(detectEdgeSide(nearRight, 260)).toBe('right');
  });

  it('远离边缘时返回 null', () => {
    expect(detectEdgeSide(960, 260)).toBeNull();
  });
});
