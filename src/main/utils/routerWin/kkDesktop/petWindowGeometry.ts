/** 宠物窗口顶部预留区高度（气泡/看板空间，px） */
export const PET_BUBBLE_RESERVED_PX = 280;

/** 宠物窗口水平余量（左右各预留，容纳角标按钮与气泡内边距，px） */
export const PET_WINDOW_H_PADDING_PX = 40;

/** 宠物窗口最小宽度（px） */
export const PET_WINDOW_MIN_WIDTH_PX = 320;

/** 看板模式窗口尺寸（容纳 560x320 看板 + 四周外部点击缓冲区） */
export const PET_BOARD_WINDOW = { width: 760, height: 480 };

/** 宠物位置屏幕边距（px） */
export const PET_POSITION_PADDING_PX = 8;

/** 窗口边界 */
export type WindowRect = { x: number; y: number; width: number; height: number };

/** 工作区矩形 */
export type WorkAreaRect = { x: number; y: number; width: number; height: number };

/** 宠物模式窗口尺寸（宽含水平余量，高含顶部预留区） */
export const petWindowSize = (size: number): { width: number; height: number } => ({
  width: Math.max(size + PET_WINDOW_H_PADDING_PX * 2, PET_WINDOW_MIN_WIDTH_PX),
  height: size + PET_BUBBLE_RESERVED_PX,
});

/** 夹取窗口左上角到工作区内（窗口不完整出界） */
export const clampWindowPoint = (
  x: number,
  y: number,
  width: number,
  height: number,
  workArea: WorkAreaRect,
): { x: number; y: number } => {
  const minX = workArea.x;
  const minY = workArea.y;
  const maxX = Math.max(minX, workArea.x + workArea.width - width);
  const maxY = Math.max(minY, workArea.y + workArea.height - height);
  return {
    x: Math.min(Math.max(x, minX), maxX),
    y: Math.min(Math.max(y, minY), maxY),
  };
};

/** 宠物左上角屏幕坐标 -> 窗口左上角屏幕坐标（宠物水平居中、贴窗口底部） */
export const petPointToWindowPoint = (
  petX: number,
  petY: number,
  size: number,
): { x: number; y: number } => {
  const { width } = petWindowSize(size);
  return {
    x: petX - (width - size) / 2,
    y: petY - PET_BUBBLE_RESERVED_PX,
  };
};

/** 窗口左上角屏幕坐标 -> 宠物左上角屏幕坐标（持久化语义） */
export const windowPointToPetPoint = (
  winX: number,
  winY: number,
  size: number,
): { x: number; y: number } => {
  const { width } = petWindowSize(size);
  return {
    x: winX + (width - size) / 2,
    y: winY + PET_BUBBLE_RESERVED_PX,
  };
};

/** 由宠物位置构建完整窗口边界（clamp 到工作区） */
export const buildPetWindowBounds = (
  petX: number,
  petY: number,
  size: number,
  workArea: WorkAreaRect,
): WindowRect => {
  const { width, height } = petWindowSize(size);
  const raw = petPointToWindowPoint(petX, petY, size);
  const point = clampWindowPoint(raw.x, raw.y, width, height, workArea);
  return { ...point, width, height };
};

/** 判定窗口是否贴工作区左/右缘（贴边偷看判定） */
export const detectWindowEdge = (
  winX: number,
  width: number,
  workArea: WorkAreaRect,
): 'left' | 'right' | null => {
  if (Math.abs(winX - workArea.x) <= 1) {
    return 'left';
  }
  if (Math.abs(workArea.x + workArea.width - (winX + width)) <= 1) {
    return 'right';
  }
  return null;
};

/** 尺寸变化后的窗口边界（保持宠物底部中心不动，clamp 到工作区） */
export const resizePetWindowBounds = (
  current: WindowRect,
  nextSize: number,
  workArea: WorkAreaRect,
): WindowRect => {
  const centerX = current.x + current.width / 2;
  const bottomY = current.y + current.height;
  const next = petWindowSize(nextSize);
  const point = clampWindowPoint(
    centerX - next.width / 2,
    bottomY - next.height,
    next.width,
    next.height,
    workArea,
  );
  return { ...point, ...next };
};
