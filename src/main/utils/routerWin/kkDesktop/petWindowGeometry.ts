/** 宠物窗口顶部预留区高度（气泡/看板空间，px） */
export const PET_BUBBLE_RESERVED_PX = 280;

/** 宠物窗口水平余量（左右各预留，容纳角标按钮与气泡内边距，px） */
export const PET_WINDOW_H_PADDING_PX = 40;

/** 宠物窗口最小宽度（px） */
export const PET_WINDOW_MIN_WIDTH_PX = 320;

/** 精灵球形态宠物边长（px，固定规格） */
export const ORB_PET_SIZE = 112;

/** 看板面板尺寸（shell 含内边距；按实际内容高度预留 2px 渲染缓冲） */
export const PET_BOARD_PANEL = { width: 592, height: 528 };

/** 任务列表面板尺寸（左列表 + 右只读详情；预留渲染误差缓冲） */
export const PET_TASKS_PANEL = { width: 880, height: 560 };

/** 对话面板尺寸（宠物标签 + 历史轮次列表 + 输入区；预留渲染误差缓冲） */
export const PET_CHAT_PANEL = { width: 720, height: 600 };

/** 看板与宠物最小间距（px） */
export const BOARD_PET_GAP_PX = 8;

/** 看板窗口视觉内边距（宠物四周留白；底部贴边） */
const BOARD_WINDOW_PAD = { top: 48, left: 40, right: 40, bottom: 0 };

/** 宠物位置屏幕边距（px） */
export const PET_POSITION_PADDING_PX = 8;

/** 通用矩形 */
export type Rect = { x: number; y: number; width: number; height: number };

/** 窗口边界 */
export type WindowRect = Rect;

/** 工作区矩形 */
export type WorkAreaRect = { x: number; y: number; width: number; height: number };

/** 看板布局规划结果（窗口边界 + 宠物/看板的窗口内左上角坐标） */
export type BoardLayoutPlan = {
  /** 窗口边界（已 clamp 到工作区） */
  window: WindowRect;
  /** 宠物左上角窗口内坐标 */
  pet: { x: number; y: number };
  /** 看板左上角窗口内坐标 */
  board: { x: number; y: number };
};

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

/** 判定窗口与显示器在垂直方向是否重叠 */
const overlapsVertically = (win: Rect, display: WorkAreaRect): boolean =>
  win.y < display.y + display.height && display.y < win.y + win.height;

/** 判定窗口是否贴在虚拟桌面外缘（邻接显示器接缝不算外缘） */
export const detectOuterWindowEdge = (
  win: Rect,
  display: WorkAreaRect,
  siblings: WorkAreaRect[],
): 'left' | 'right' | null => {
  const side = detectWindowEdge(win.x, win.width, display);
  if (!side) {
    return null;
  }
  // info 接缝侧存在垂直重叠的相邻显示器时视为内部接缝，不触发偷看吸附
  const adjacent = siblings.some((sibling) => {
    if (!overlapsVertically(win, sibling)) {
      return false;
    }
    return side === 'left'
      ? Math.abs(sibling.x + sibling.width - display.x) <= 1
      : Math.abs(sibling.x - (display.x + display.width)) <= 1;
  });
  return adjacent ? null : side;
};

/** 判定两矩形是否相交 */
const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** 由宠物与看板矩形展开并集窗口（原点优先 union 左上外扩；尺寸不足时反向扩窗，clamp 工作区） */
const buildUnionWindow = (
  pet: Rect,
  board: Rect,
  workArea: WorkAreaRect,
): BoardLayoutPlan => {
  const unionX = Math.min(pet.x, board.x);
  const unionY = Math.min(pet.y, board.y);
  const unionRight = Math.max(pet.x + pet.width, board.x + board.width);
  const unionBottom = Math.max(pet.y + pet.height, board.y + board.height);
  const unionWidth = unionRight - unionX;
  const unionHeight = unionBottom - unionY;
  /** 期望原点（union 左上外扩 pad） */
  const wantX = unionX - BOARD_WINDOW_PAD.left;
  const wantY = unionY - BOARD_WINDOW_PAD.top;
  /** 期望尺寸（union + 双向 pad；上限工作区） */
  const width = Math.min(unionWidth + BOARD_WINDOW_PAD.left + BOARD_WINDOW_PAD.right, workArea.width);
  const height = Math.min(unionHeight + BOARD_WINDOW_PAD.top + BOARD_WINDOW_PAD.bottom, workArea.height);
  // info 原点 clamp；clamp 左移/上移原点后，内容到原点距离变大，尺寸需按内容实际跨度兜底
  const point = clampWindowPoint(wantX, wantY, width, height, workArea);
  const spanX = Math.max(unionRight, pet.x + pet.width, board.x + board.width);
  const spanY = Math.max(unionBottom, pet.y + pet.height, board.y + board.height);
  const needWidth = Math.min(spanX - point.x + BOARD_WINDOW_PAD.right, workArea.width - (point.x - workArea.x));
  const needHeight = Math.min(spanY - point.y + BOARD_WINDOW_PAD.bottom, workArea.height - (point.y - workArea.y));
  return {
    window: {
      x: point.x,
      y: point.y,
      width: Math.max(width, Math.min(needWidth, workArea.width)),
      height: Math.max(height, Math.min(needHeight, workArea.height)),
    },
    pet: { x: pet.x - point.x, y: pet.y - point.y },
    board: { x: board.x - point.x, y: board.y - point.y },
  };
};

/** 单一候选位校验：窗口需完整容纳宠物与看板且两者不相交 */
const planBoardWindow = (
  pet: Rect,
  board: Rect,
  workArea: WorkAreaRect,
): BoardLayoutPlan | null => {
  const plan = buildUnionWindow(pet, board, workArea);
  const petFits =
    plan.pet.x >= 0 &&
    plan.pet.y >= 0 &&
    plan.pet.x + pet.width <= plan.window.width &&
    plan.pet.y + pet.height <= plan.window.height;
  const boardFits =
    plan.board.x >= 0 &&
    plan.board.y >= 0 &&
    plan.board.x + board.width <= plan.window.width &&
    plan.board.y + board.height <= plan.window.height;
  if (!petFits || !boardFits || rectsOverlap(pet, board)) {
    return null;
  }
  return plan;
};

/** 面板尺寸规格（看板/任务列表等弹层共用） */
export type PanelSize = { width: number; height: number };

/** 面板矩形夹取到工作区内（面板大于工作区时贴工作区原点，尽力展示左上部分） */
const clampPanelRect = (rect: Rect, workArea: WorkAreaRect): Rect => {
  const maxX = Math.max(workArea.x, workArea.x + workArea.width - rect.width);
  const maxY = Math.max(workArea.y, workArea.y + workArea.height - rect.height);
  return {
    ...rect,
    x: Math.min(Math.max(rect.x, workArea.x), maxX),
    y: Math.min(Math.max(rect.y, workArea.y), maxY),
  };
};

/** 规划面板布局（头顶 → 左侧 → 右侧 → 脚下 → 夹取到工作区的头顶位） */
export const planPanelLayout = (
  pet: Rect,
  workArea: WorkAreaRect,
  panel: PanelSize,
): BoardLayoutPlan => {
  const { width, height } = panel;
  const gap = BOARD_PET_GAP_PX;
  const centerX = pet.x + pet.width / 2;
  const centerY = pet.y + pet.height / 2;
  /** 候选面板矩形（按展示优先级排列） */
  const candidates: Rect[] = [
    { x: centerX - width / 2, y: pet.y - gap - height, width, height },
    { x: pet.x - gap - width, y: centerY - height / 2, width, height },
    { x: pet.x + pet.width + gap, y: centerY - height / 2, width, height },
    { x: centerX - width / 2, y: pet.y + pet.height + gap, width, height },
  ];
  for (const board of candidates) {
    // info 候选先夹取到工作区：贴边/小屏时平移面板而非裁剪，避免面板操作按钮被窗口裁掉
    const plan = planBoardWindow(pet, clampPanelRect(board, workArea), workArea);
    if (plan) {
      return plan;
    }
  }
  return buildUnionWindow(pet, clampPanelRect(candidates[0], workArea), workArea);
};

/** 规划看板布局（用量看板面板） */
export const planBoardLayout = (pet: Rect, workArea: WorkAreaRect): BoardLayoutPlan =>
  planPanelLayout(pet, workArea, PET_BOARD_PANEL);

/** 规划任务列表面板布局（左列表 + 右只读详情） */
export const planTasksLayout = (pet: Rect, workArea: WorkAreaRect): BoardLayoutPlan =>
  planPanelLayout(pet, workArea, PET_TASKS_PANEL);

/** 规划对话面板布局（宠物标签 + 历史轮次 + 输入区） */
export const planChatLayout = (pet: Rect, workArea: WorkAreaRect): BoardLayoutPlan =>
  planPanelLayout(pet, workArea, PET_CHAT_PANEL);
