/** 视口边距（宠物坐标限制在视口内留出的边距） */
export const VIEWPORT_PADDING_PX = 8;

/** 贴边判定距离（松手时距视口左/右缘小于该值进入贴边模式） */
export const EDGE_SNAP_PX = 24;

/** 贴边露出宽度（peek 图暴露在视口边缘的宽度） */
export const PEEK_VISIBLE_PX = 40;

/** 漫游缓动时长（毫秒，与 RoamBox transition 保持一致） */
export const ROAM_TRANSITION_MS = 2400;

/** 漫游间隔下限（毫秒） */
export const ROAM_INTERVAL_MIN_MS = 6000;

/** 漫游间隔上限（毫秒） */
export const ROAM_INTERVAL_MAX_MS = 12000;

/** 视口内随机目标点（留出宠物尺寸边距，避免宠物出界） */
export const pickRoamTarget = (
  petSize: number,
): { x: number; y: number } => {
  const maxX = Math.max(0, window.innerWidth - petSize - VIEWPORT_PADDING_PX * 2);
  const maxY = Math.max(0, window.innerHeight - petSize - VIEWPORT_PADDING_PX * 2);
  return {
    x: VIEWPORT_PADDING_PX + Math.random() * maxX,
    y: VIEWPORT_PADDING_PX + Math.random() * maxY,
  };
};

/** 夹取宠物坐标到视口可用范围 */
export const clampPetPosition = (
  x: number,
  y: number,
  petSize: number,
): { x: number; y: number } => {
  const minX = VIEWPORT_PADDING_PX;
  const minY = VIEWPORT_PADDING_PX;
  const maxX = Math.max(minX, window.innerWidth - petSize - VIEWPORT_PADDING_PX);
  const maxY = Math.max(minY, window.innerHeight - petSize - VIEWPORT_PADDING_PX);
  return {
    x: Math.min(Math.max(x, minX), maxX),
    y: Math.min(Math.max(y, minY), maxY),
  };
};

/** 判断松手坐标是否贴近视口左/右缘（贴边偷看判定） */
export const detectEdgeSide = (
  x: number,
  petSize: number,
): 'left' | 'right' | null => {
  if (x - VIEWPORT_PADDING_PX < EDGE_SNAP_PX) {
    return 'left';
  }
  if (window.innerWidth - VIEWPORT_PADDING_PX - (x + petSize) < EDGE_SNAP_PX) {
    return 'right';
  }
  return null;
};
