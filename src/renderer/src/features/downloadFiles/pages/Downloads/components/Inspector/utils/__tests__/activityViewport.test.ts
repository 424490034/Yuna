import {
  ACTIVITY_CHART_HEIGHT,
  ACTIVITY_CHART_WIDTH,
  ACTIVITY_MAX_ZOOM,
  ACTIVITY_MIN_ZOOM,
  activityViewportTransform,
  createActivityViewport,
  panActivityViewport,
  wheelActivityViewport,
  zoomActivityViewport,
} from '../activityViewport';

describe('Inspector activity viewport utils', () => {
  it('滚轮缩放限制在上下限内', () => {
    const zoomedIn = wheelActivityViewport(
      createActivityViewport(),
      -10000,
    );
    const zoomedOut = wheelActivityViewport(zoomedIn, 10000);

    expect(zoomedIn.zoom).toBe(ACTIVITY_MAX_ZOOM);
    expect(zoomedOut.zoom).toBe(ACTIVITY_MIN_ZOOM);
  });

  it('拖拽平移在放大后被限制在画布范围内', () => {
    const viewport = zoomActivityViewport(createActivityViewport(), 2);
    const panned = panActivityViewport(viewport, 9999, -9999);

    expect(panned.offsetX).toBe(ACTIVITY_CHART_WIDTH / 2);
    expect(panned.offsetY).toBe(-ACTIVITY_CHART_HEIGHT / 2);
  });

  it('重置视口恢复 100% 且清除偏移', () => {
    const reset = createActivityViewport();

    expect(reset).toEqual({ zoom: ACTIVITY_MIN_ZOOM, offsetX: 0, offsetY: 0 });
    expect(activityViewportTransform(reset)).toBe(
      'translate(0.00 0.00) scale(1.000)',
    );
  });

  it('未放大时平移不产生偏移', () => {
    const panned = panActivityViewport(createActivityViewport(), 80, 60);

    expect(panned.offsetX).toBe(0);
    expect(panned.offsetY).toBe(0);
  });
});
