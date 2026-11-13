import type { Layout } from 'react-grid-layout';

/** 仪表盘磁贴标识 */
export type DashboardTileId =
  | 'engine'
  | 'speedLimit'
  | 'speedDown'
  | 'speedUp'
  | 'active'
  | 'transfer'
  | 'activity'
  | 'tasks'
  | 'nat';

/** 磁贴标题 */
export const TILE_LABELS: Record<DashboardTileId, string> = {
  engine: '引擎',
  speedLimit: '限速',
  speedDown: '下载速度',
  speedUp: '上传速度',
  active: '活跃任务',
  transfer: '传输',
  activity: '活动',
  tasks: '任务',
  nat: 'NAT',
};

/** 布局预设 */
export const PRESETS: Record<string, DashboardTileId[]> = {
  all: Object.keys(TILE_LABELS) as DashboardTileId[],
  taskFocus: ['engine', 'speedLimit', 'active', 'tasks', 'nat'],
  speedFocus: ['speedLimit', 'speedDown', 'speedUp', 'active', 'transfer'],
};

/** 布局存储键 */
export const DASHBOARD_LAYOUT_KEY = 'download-center-dashboard-layout';

/** 仪表盘布局项 */
export type DashboardLayoutItem = Omit<Layout, 'i'> & {
  /** 磁贴标识 */
  i: DashboardTileId;
  /** 最小宽度 */
  minW: number;
  /** 最小高度 */
  minH: number;
};

/** 默认布局 */
export const DEFAULT_DASHBOARD_LAYOUT: DashboardLayoutItem[] = [
  { i: 'engine', x: 0, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
  { i: 'speedLimit', x: 1, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
  { i: 'speedDown', x: 2, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
  { i: 'speedUp', x: 3, y: 0, w: 1, h: 1, minW: 1, minH: 1 },
  { i: 'active', x: 0, y: 1, w: 2, h: 1, minW: 1, minH: 1 },
  { i: 'transfer', x: 2, y: 1, w: 2, h: 1, minW: 1, minH: 1 },
  { i: 'activity', x: 0, y: 2, w: 2, h: 1, minW: 1, minH: 1 },
  { i: 'tasks', x: 2, y: 2, w: 1, h: 1, minW: 1, minH: 1 },
  { i: 'nat', x: 3, y: 2, w: 1, h: 1, minW: 1, minH: 1 },
];

/**
 * 判断是否为合法磁贴标识
 * @param value 待判断值
 * @returns 是否合法
 */
export const isDashboardTileId = (
  value: string,
): value is DashboardTileId =>
  Object.prototype.hasOwnProperty.call(TILE_LABELS, value);

/**
 * 检查网格区域是否空闲
 * @param occupied 占用表
 * @param x 起始列
 * @param y 起始行
 * @param width 宽度
 * @param height 高度
 * @returns 是否空闲
 */
const canPlace = (
  occupied: boolean[][],
  x: number,
  y: number,
  width: number,
  height: number,
): boolean => {
  for (let row = y; row < y + height; row += 1) {
    for (let column = x; column < x + width; column += 1) {
      if (occupied[row]?.[column]) {
        return false;
      }
    }
  }
  return true;
};

/**
 * 标记网格区域占用
 * @param occupied 占用表
 * @param x 起始列
 * @param y 起始行
 * @param width 宽度
 * @param height 高度
 */
const markPlace = (
  occupied: boolean[][],
  x: number,
  y: number,
  width: number,
  height: number,
) => {
  for (let row = y; row < y + height; row += 1) {
    if (!occupied[row]) {
      occupied[row] = [];
    }
    for (let column = x; column < x + width; column += 1) {
      occupied[row][column] = true;
    }
  }
};

/**
 * 按可见磁贴重新紧凑排列
 * 隐藏磁贴后自动填补空位，避免仪表盘出现大片空白
 * @param layout 完整布局
 * @param visibleIds 可见磁贴
 * @returns 紧凑布局
 */
export const packDashboardLayout = (
  layout: DashboardLayoutItem[],
  visibleIds: DashboardTileId[],
): DashboardLayoutItem[] => {
  const visibleSet = new Set(visibleIds);
  const items = layout
    .filter((item) => visibleSet.has(item.i))
    .sort((left, right) => left.y - right.y || left.x - right.x);
  const occupied: boolean[][] = [];
  const columns = 4;

  return items.map((item) => {
    const width = Math.min(item.w, columns);
    let y = 0;
    let x = 0;
    let placed = false;

    while (!placed) {
      for (x = 0; x <= columns - width; x += 1) {
        if (canPlace(occupied, x, y, width, item.h)) {
          placed = true;
          break;
        }
      }
      if (!placed) {
        y += 1;
      }
    }

    markPlace(occupied, x, y, width, item.h);
    return { ...item, x, y, w: width };
  });
};
