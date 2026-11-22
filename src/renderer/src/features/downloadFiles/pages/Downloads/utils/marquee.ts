/** 视口坐标点 */
export interface MarqueePoint {
  /** 水平坐标 */
  x: number;
  /** 垂直坐标 */
  y: number;
}

/** 视口坐标矩形 */
export interface MarqueeRect {
  /** 左边界 */
  left: number;
  /** 上边界 */
  top: number;
  /** 右边界 */
  right: number;
  /** 下边界 */
  bottom: number;
}

/** 行区间结果，结束索引不含 */
export interface MarqueeRowRange {
  /** 起始行索引 */
  startIndex: number;
  /** 结束行索引 */
  endIndex: number;
}

/** 拖动上下文 */
export interface MarqueeDragState {
  /** 起点 */
  start: MarqueePoint;
  /** 拖动前选择 */
  baseIds: string[];
  /** 是否追加或切换 */
  additive: boolean;
  /** 是否已超过拖动阈值 */
  moved: boolean;
}

/** 拖动阶段回调 */
export interface MarqueeSelectionHandlers {
  /** 更新命中行 */
  applySelection: (event: MouseEvent) => void;
  /** 取消并恢复选择 */
  cancelDrag: () => void;
  /** 结束拖动 */
  finishDrag: () => void;
}

/** 可交互元素选择器 */
const INTERACTIVE_SELECTOR =
  'button, a, input, select, textarea, label, [role="checkbox"], [role="button"], [role="menuitem"], [contenteditable="true"]';

/** 任务行标记选择器 */
const ROW_SELECTOR = '[data-downloads-row]';

/** 行区间计算参数 */
export interface MarqueeRowRangeInput {
  /** 框选矩形 */
  rect: MarqueeRect;
  /** 纵向滚动偏移 */
  scrollTop: number;
  /** 横向滚动偏移 */
  scrollLeft?: number;
  /** 粘性表头高度 */
  headerHeight: number;
  /** 行高 */
  rowHeight: number;
  /** 可见任务总数 */
  itemCount: number;
  /** 可视区域高度 */
  viewportHeight: number;
  /** 可滚动内容宽度 */
  contentWidth?: number;
}

/** 转为安全数值 */
const safeNumber = (value: number): number =>
  Number.isFinite(value) ? value : 0;

/** 转为安全非负数值 */
const safeNonNegative = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

/**
 * 由起止点生成规范矩形，支持反向拖动
 * @param start 起点
 * @param end 终点
 * @returns 规范矩形
 */
export const createMarqueeRect = (
  start: MarqueePoint,
  end: MarqueePoint,
): MarqueeRect => ({
  left: Math.min(safeNumber(start.x), safeNumber(end.x)),
  top: Math.min(safeNumber(start.y), safeNumber(end.y)),
  right: Math.max(safeNumber(start.x), safeNumber(end.x)),
  bottom: Math.max(safeNumber(start.y), safeNumber(end.y)),
});

/**
 * 计算与框选矩形相交的行区间
 * 先剔除粘性表头并叠加滚动偏移，再换算为虚拟列表行索引
 * @param input 行区间计算参数
 * @returns 相交行区间
 */
export const resolveMarqueeRowRange = ({
  rect,
  scrollTop,
  scrollLeft = 0,
  headerHeight,
  rowHeight,
  itemCount,
  viewportHeight,
  contentWidth,
}: MarqueeRowRangeInput): MarqueeRowRange => {
  const safeRowHeight = rowHeight > 0 ? rowHeight : 1;
  const safeHeaderHeight = safeNonNegative(headerHeight);
  const safeViewport = safeNonNegative(viewportHeight);
  const safeCount = Number.isFinite(itemCount)
    ? Math.max(0, Math.floor(itemCount))
    : 0;
  const safeScrollTop = safeNonNegative(scrollTop);
  const safeScrollLeft = safeNumber(scrollLeft);
  const bodyTop = Math.min(safeHeaderHeight, safeViewport);
  const bodyBottom = Math.max(bodyTop, safeViewport);
  const rectTop = safeNumber(rect.top);
  const rectBottom = safeNumber(rect.bottom);
  const rectLeft = safeNumber(rect.left);
  const rectRight = safeNumber(rect.right);
  const top = Math.min(Math.max(rectTop, bodyTop), bodyBottom);
  const bottom = Math.min(Math.max(rectBottom, bodyTop), bodyBottom);

  if (safeCount === 0 || bottom - top <= 0) {
    return { startIndex: 0, endIndex: 0 };
  }

  // 冻结列始终覆盖行首，横向命中按滚动后的内容坐标判断
  if (contentWidth !== undefined) {
    const safeContentWidth = safeNonNegative(contentWidth);
    const contentLeft = rectLeft + safeScrollLeft;
    const contentRight = rectRight + safeScrollLeft;
    if (
      safeContentWidth <= 0 ||
      contentRight <= 0 ||
      contentLeft >= safeContentWidth
    ) {
      return { startIndex: 0, endIndex: 0 };
    }
  }

  // 视口坐标叠加滚动偏移后对应内容坐标
  const contentTop = top + safeScrollTop;
  const contentBottom = bottom + safeScrollTop;
  const startIndex = Math.min(
    safeCount,
    Math.max(0, Math.floor((contentTop - safeHeaderHeight) / safeRowHeight)),
  );
  const endIndex = Math.min(
    safeCount,
    Math.max(0, Math.ceil((contentBottom - safeHeaderHeight) / safeRowHeight)),
  );

  return {
    startIndex: Math.min(startIndex, endIndex),
    endIndex,
  };
};

/**
 * 判断事件目标是否位于任务行或可交互元素内
 * @param target 事件目标
 * @returns 是否禁止启动框选
 */
export const isMarqueeBlockedTarget = (
  target: EventTarget | null,
): boolean => {
  if (!(target instanceof Element)) {
    return false;
  }
  return Boolean(target.closest(`${ROW_SELECTOR}, ${INTERACTIVE_SELECTOR}`));
};

/**
 * 切换命中行，拖动前选中项与命中项做对称差
 * @param baseIds 拖动前选择
 * @param hitIds 框选命中任务
 * @returns 切换后的选择
 */
export const toggleMarqueeSelection = (
  baseIds: string[],
  hitIds: string[],
): string[] => {
  const baseSet = new Set(baseIds);
  const hitSet = new Set(hitIds);
  const next = baseIds.filter((id) => !hitSet.has(id));
  hitIds.forEach((id) => {
    if (!baseSet.has(id)) {
      next.push(id);
    }
  });
  return next;
};

/**
 * 判断两次选择是否一致
 * @param left 选择 A
 * @param right 选择 B
 * @returns 是否一致
 */
export const isSameSelection = (left: string[], right: string[]): boolean =>
  left.length === right.length && left.every((id, index) => id === right[index]);
