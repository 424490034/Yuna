/** 活动图表逻辑宽度 */
export const ACTIVITY_CHART_WIDTH = 1000;

/** 活动图表逻辑高度 */
export const ACTIVITY_CHART_HEIGHT = 300;

/** 最小缩放倍率 */
export const ACTIVITY_MIN_ZOOM = 1;

/** 最大缩放倍率 */
export const ACTIVITY_MAX_ZOOM = 8;

/** 按钮与键盘缩放步进 */
export const ACTIVITY_ZOOM_STEP = 1.5;

/** 键盘平移步长，单位为逻辑坐标 */
export const ACTIVITY_PAN_STEP = 40;

/** 滚轮缩放灵敏度 */
const WHEEL_ZOOM_SENSITIVITY = 0.0015;

/** 视口焦点 */
export interface ActivityViewportFocus {
  /** 横坐标 */
  x: number;
  /** 纵坐标 */
  y: number;
}

/** 活动图表视口 */
export interface ActivityViewport {
  /** 缩放倍率 */
  zoom: number;
  /** 横向偏移 */
  offsetX: number;
  /** 纵向偏移 */
  offsetY: number;
}

/**
 * 创建默认视口
 * @returns 100% 且无偏移的视口
 */
export const createActivityViewport = (): ActivityViewport => ({
  zoom: ACTIVITY_MIN_ZOOM,
  offsetX: 0,
  offsetY: 0,
});

/**
 * 限制单轴偏移
 * @param value 原始偏移
 * @param limit 允许的最大绝对值
 * @returns 限制后的偏移
 */
const clampOffset = (value: number, limit: number): number => {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.min(limit, Math.max(-limit, value));
};

/**
 * 限制缩放倍率
 * @param zoom 原始倍率
 * @returns 位于上下限之间的倍率
 */
export const clampActivityZoom = (zoom: number): number => {
  if (!Number.isFinite(zoom)) {
    return ACTIVITY_MIN_ZOOM;
  }
  return Math.min(ACTIVITY_MAX_ZOOM, Math.max(ACTIVITY_MIN_ZOOM, zoom));
};

/**
 * 限制视口，保证放大内容始终覆盖画布
 * @param viewport 原始视口
 * @returns 合法视口
 */
export const clampActivityViewport = (
  viewport: ActivityViewport,
): ActivityViewport => {
  const zoom = clampActivityZoom(viewport.zoom);
  const maxOffsetX = (ACTIVITY_CHART_WIDTH * (zoom - 1)) / 2;
  const maxOffsetY = (ACTIVITY_CHART_HEIGHT * (zoom - 1)) / 2;
  return {
    zoom,
    offsetX: clampOffset(viewport.offsetX, maxOffsetX),
    offsetY: clampOffset(viewport.offsetY, maxOffsetY),
  };
};

/**
 * 以指定焦点缩放视口
 * @param viewport 原始视口
 * @param targetZoom 目标倍率
 * @param focus 缩放焦点，默认画布中心
 * @returns 缩放后的视口
 */
export const zoomActivityViewport = (
  viewport: ActivityViewport,
  targetZoom: number,
  focus?: ActivityViewportFocus,
): ActivityViewport => {
  const zoom = clampActivityZoom(targetZoom);
  const safeFocus = focus ?? {
    x: ACTIVITY_CHART_WIDTH / 2,
    y: ACTIVITY_CHART_HEIGHT / 2,
  };
  const originX = safeFocus.x - ACTIVITY_CHART_WIDTH / 2;
  const originY = safeFocus.y - ACTIVITY_CHART_HEIGHT / 2;
  const ratio = zoom / viewport.zoom;
  return clampActivityViewport({
    zoom,
    offsetX: originX - (originX - viewport.offsetX) * ratio,
    offsetY: originY - (originY - viewport.offsetY) * ratio,
  });
};

/**
 * 按逻辑坐标平移视口
 * @param viewport 原始视口
 * @param deltaX 横向位移
 * @param deltaY 纵向位移
 * @returns 平移后的视口
 */
export const panActivityViewport = (
  viewport: ActivityViewport,
  deltaX: number,
  deltaY: number,
): ActivityViewport =>
  clampActivityViewport({
    zoom: viewport.zoom,
    offsetX: viewport.offsetX + deltaX,
    offsetY: viewport.offsetY + deltaY,
  });

/**
 * 处理滚轮或触控板缩放
 * @param viewport 原始视口
 * @param deltaY 滚轮纵向增量
 * @param focus 缩放焦点
 * @returns 缩放后的视口
 */
export const wheelActivityViewport = (
  viewport: ActivityViewport,
  deltaY: number,
  focus?: ActivityViewportFocus,
): ActivityViewport =>
  zoomActivityViewport(
    viewport,
    viewport.zoom * Math.exp(-deltaY * WHEEL_ZOOM_SENSITIVITY),
    focus,
  );

/**
 * 读取客户端坐标对应的图表逻辑坐标
 * @param node 画布节点
 * @param clientX 客户端横坐标
 * @param clientY 客户端纵坐标
 * @returns 图表逻辑坐标
 */
export const readActivityFocusPoint = (
  node: HTMLElement,
  clientX: number,
  clientY: number,
): ActivityViewportFocus => {
  const rect = node.getBoundingClientRect();
  const width = rect.width || ACTIVITY_CHART_WIDTH;
  const height = rect.height || ACTIVITY_CHART_HEIGHT;
  return {
    x: ((clientX - rect.left) / width) * ACTIVITY_CHART_WIDTH,
    y: ((clientY - rect.top) / height) * ACTIVITY_CHART_HEIGHT,
  };
};

/**
 * 生成 SVG 内容变换
 * @param viewport 视口
 * @returns 以画布中心为原点的变换串
 */
export const activityViewportTransform = (
  viewport: ActivityViewport,
): string => {
  const translateX =
    (ACTIVITY_CHART_WIDTH / 2) * (1 - viewport.zoom) + viewport.offsetX;
  const translateY =
    (ACTIVITY_CHART_HEIGHT / 2) * (1 - viewport.zoom) + viewport.offsetY;
  return `translate(${translateX.toFixed(2)} ${translateY.toFixed(2)}) scale(${viewport.zoom.toFixed(3)})`;
};
