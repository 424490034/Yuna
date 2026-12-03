/**
 * popupPlacement — 桌宠附近弹层的视口避让计算。
 *
 * 依次尝试宠物上方、右侧、左侧、下方，选择第一个能完整容纳弹层的方位；
 * 四向都放不下时选可用面积最大的方位并夹取到视口内，保证弹层始终可见。
 */

/** 宠物矩形（左上角 + 边长） */
export interface PetAnchorRect {
  /** 左上角 x */
  x: number;
  /** 左上角 y */
  y: number;
  /** 宠物边长 */
  size: number;
}

/** 弹层尺寸 */
export interface PopupSize {
  /** 宽 */
  width: number;
  /** 高 */
  height: number;
}

/** 视口尺寸 */
export interface PopupViewport {
  /** 宽 */
  width: number;
  /** 高 */
  height: number;
}

/** 弹层方位 */
export type PopupSide = 'top' | 'bottom' | 'left' | 'right';

/** 弹层落点 */
export interface PopupPosition {
  /** 左边界 */
  left: number;
  /** 上边界 */
  top: number;
  /** 命中的方位 */
  side: PopupSide;
}

/** 弹层与宠物间距 */
const POPUP_GAP = 8;
/** 弹层与视口边缘间距 */
const POPUP_MARGIN = 8;

/** 方位尝试顺序（优先头顶，其次左右，最后脚下） */
const SIDE_ORDER: readonly PopupSide[] = ['top', 'right', 'left', 'bottom'];

/** 夹取数值到区间 */
const clampValue = (value: number, min: number, max: number): number =>
  Math.min(Math.max(value, min), Math.max(min, max));

/** 计算某一方位的原始落点 */
const candidateFor = (
  side: PopupSide,
  pet: PetAnchorRect,
  size: PopupSize,
): { left: number; top: number } => {
  const petCenterX = pet.x + pet.size / 2;
  const petCenterY = pet.y + pet.size / 2;
  if (side === 'top') {
    return { left: petCenterX - size.width / 2, top: pet.y - POPUP_GAP - size.height };
  }
  if (side === 'bottom') {
    return { left: petCenterX - size.width / 2, top: pet.y + pet.size + POPUP_GAP };
  }
  if (side === 'right') {
    return { left: pet.x + pet.size + POPUP_GAP, top: petCenterY - size.height / 2 };
  }
  return { left: pet.x - POPUP_GAP - size.width, top: petCenterY - size.height / 2 };
};

/** 判断落点是否完整落在视口内 */
const fitsViewport = (point: { left: number; top: number }, size: PopupSize, viewport: PopupViewport): boolean =>
  point.left >= POPUP_MARGIN &&
  point.top >= POPUP_MARGIN &&
  point.left + size.width <= viewport.width - POPUP_MARGIN &&
  point.top + size.height <= viewport.height - POPUP_MARGIN;

/** 计算方位可用面积（用于全向都放不下时的兜底） */
const availableArea = (side: PopupSide, pet: PetAnchorRect, viewport: PopupViewport): number => {
  if (side === 'top') return Math.max(0, pet.y - POPUP_GAP) * viewport.width;
  if (side === 'bottom') return Math.max(0, viewport.height - (pet.y + pet.size + POPUP_GAP)) * viewport.width;
  if (side === 'left') return Math.max(0, pet.x - POPUP_GAP) * viewport.height;
  return Math.max(0, viewport.width - (pet.x + pet.size + POPUP_GAP)) * viewport.height;
};

/** 计算宠物附近弹层落点 */
export const computePetPopupPosition = (params: {
  /** 宠物矩形 */
  pet: PetAnchorRect;
  /** 弹层尺寸 */
  size: PopupSize;
  /** 视口 */
  viewport: PopupViewport;
}): PopupPosition => {
  const { pet, size, viewport } = params;
  for (const side of SIDE_ORDER) {
    const point = candidateFor(side, pet, size);
    if (fitsViewport(point, size, viewport)) {
      return { left: point.left, top: point.top, side };
    }
  }
  // info 四向都放不下：选可用面积最大的方位，再夹取到视口内（超高时由弹层自己滚动）
  const side = [...SIDE_ORDER].sort((a, b) => availableArea(b, pet, viewport) - availableArea(a, pet, viewport))[0];
  const point = candidateFor(side, pet, size);
  return {
    left: clampValue(point.left, POPUP_MARGIN, viewport.width - size.width - POPUP_MARGIN),
    top: clampValue(point.top, POPUP_MARGIN, viewport.height - size.height - POPUP_MARGIN),
    side,
  };
};
