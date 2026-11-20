/** 虚拟窗口参数 */
export interface VirtualWindowInput {
  /** 数据总量 */
  itemCount: number;
  /** 行高 */
  rowHeight: number;
  /** 可视区域高度 */
  viewportHeight: number;
  /** 当前滚动偏移 */
  scrollTop: number;
  /** 表头高度 */
  headerHeight?: number;
  /** 额外预渲染行数 */
  overscan?: number;
}

/** 虚拟窗口结果 */
export interface VirtualWindow {
  /** 起始索引 */
  startIndex: number;
  /** 结束索引，不含 */
  endIndex: number;
  /** 可视区域可容纳行数 */
  visibleCount: number;
  /** 内容总高度 */
  totalHeight: number;
  /** 起始行顶部偏移（含表头高度） */
  offsetTop: number;
}

/** 滚动定位参数 */
export interface ScrollTargetInput {
  /** 目标索引 */
  index: number;
  /** 数据总量 */
  itemCount: number;
  /** 行高 */
  rowHeight: number;
  /** 可视区域高度 */
  viewportHeight: number;
  /** 当前滚动偏移 */
  scrollTop: number;
  /** 表头高度 */
  headerHeight?: number;
}

/** 安全行高，避免除零 */
const normalizeRowHeight = (rowHeight: number): number =>
  Number.isFinite(rowHeight) && rowHeight > 0 ? rowHeight : 1;

/** 安全数量，避免负数与小数 */
const normalizeCount = (count: number): number =>
  Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;

/** 安全可选距离 */
const normalizeNumber = (value: number): number =>
  Number.isFinite(value) ? Math.max(0, value) : 0;

/**
 * 计算固定行高虚拟窗口
 * 起始索引从可视顶部向下取整，并向上下扩展 overscan 行
 * @param input 窗口参数
 * @returns 窗口范围
 */
export const computeVirtualWindow = ({
  itemCount,
  rowHeight,
  viewportHeight,
  scrollTop,
  headerHeight = 0,
  overscan = 0,
}: VirtualWindowInput): VirtualWindow => {
  const safeRowHeight = normalizeRowHeight(rowHeight);
  const safeCount = normalizeCount(itemCount);
  const safeViewport = normalizeNumber(viewportHeight);
  const safeScrollTop = normalizeNumber(scrollTop);
  const safeHeaderHeight = normalizeNumber(headerHeight);
  const safeOverscan = normalizeCount(overscan);
  // 表头固定在顶部，行内容从表头下方开始，先扣除表头再换算首行
  const bodyScrollTop = Math.max(0, safeScrollTop - safeHeaderHeight);
  const firstVisible = Math.floor(bodyScrollTop / safeRowHeight);
  const startIndex = Math.min(
    safeCount,
    Math.max(0, firstVisible - safeOverscan),
  );
  const visibleCount =
    Math.ceil(safeViewport / safeRowHeight) + safeOverscan * 2 + 1;
  const endIndex = Math.min(safeCount, startIndex + visibleCount);
  return {
    startIndex,
    endIndex,
    visibleCount,
    totalHeight: safeCount * safeRowHeight,
    offsetTop: safeHeaderHeight + startIndex * safeRowHeight,
  };
};

/**
 * 计算把目标行完整滚动到可视区域所需的偏移
 * 已完整可见时返回 null，避免无意义滚动
 * @param input 定位参数
 * @returns 目标滚动偏移
 */
export const resolveScrollTopForIndex = ({
  index,
  itemCount,
  rowHeight,
  viewportHeight,
  scrollTop,
  headerHeight = 0,
}: ScrollTargetInput): number | null => {
  const safeRowHeight = normalizeRowHeight(rowHeight);
  const safeCount = normalizeCount(itemCount);
  const safeViewport = normalizeNumber(viewportHeight);
  const safeScrollTop = normalizeNumber(scrollTop);
  const safeHeaderHeight = normalizeNumber(headerHeight);
  if (index < 0 || index >= safeCount) {
    return null;
  }
  // 行位于粘性表头下方，实际顶部需叠加表头高度
  const rowTop = safeHeaderHeight + index * safeRowHeight;
  const rowBottom = rowTop + safeRowHeight;
  const viewBottom = safeScrollTop + safeViewport;
  if (rowTop < safeScrollTop) {
    return Math.max(0, rowTop - safeHeaderHeight);
  }
  if (rowBottom > viewBottom) {
    return Math.max(0, rowBottom - safeViewport);
  }
  return null;
};

/**
 * 判断目标行是否完整位于可视区域
 * @param input 定位参数
 * @returns 是否可见
 */
export const isIndexVisible = (input: ScrollTargetInput): boolean => {
  const safeCount = normalizeCount(input.itemCount);
  if (input.index < 0 || input.index >= safeCount) {
    return false;
  }
  const safeRowHeight = normalizeRowHeight(input.rowHeight);
  const safeHeaderHeight = normalizeNumber(input.headerHeight ?? 0);
  // 行顶部叠加表头高度后再与可视区域比较
  const rowTop = safeHeaderHeight + input.index * safeRowHeight;
  const rowBottom = rowTop + safeRowHeight;
  const safeScrollTop = normalizeNumber(input.scrollTop);
  const viewBottom = safeScrollTop + normalizeNumber(input.viewportHeight);
  return rowTop >= safeScrollTop && rowBottom <= viewBottom;
};
