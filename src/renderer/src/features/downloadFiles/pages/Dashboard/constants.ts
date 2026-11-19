import { localized } from '../../i18n';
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

/** 布局预设标识 */
export type DashboardPresetId = 'all' | 'taskFocus' | 'speedFocus' | 'compact';

/** 磁贴内容层级 */
export type DashboardTileContentLevel = 'compact' | 'summary' | 'detailed';

/** 磁贴占位尺寸 */
export interface DashboardTileSpan {
  /** 宽度（列） */
  w: number;
  /** 高度（行） */
  h: number;
}

/** 磁贴标题 */
export const TILE_LABELS: Record<DashboardTileId, string> = localized({
  engine: "Engine",
  speedLimit: "Speed limit",
  speedDown: "Download speed",
  speedUp: "Upload speed",
  active: "Active tasks",
  transfer: "Transfer",
  activity: "Activity",
  tasks: "Tasks",
  nat: 'NAT',
});

/** 布局存储键 */
export const DASHBOARD_LAYOUT_KEY = 'download-center-dashboard-layout';

/** 隐藏磁贴存储键 */
export const DASHBOARD_HIDDEN_KEY = 'download-center-dashboard-hidden';

/** 限速兜底值，仅在配置未提供有效限速时使用 */
export const DEFAULT_SPEED_LIMIT_BYTES = 1024 * 1024;

/** 网格列数 */
export const DASHBOARD_COLUMNS = 4;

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
  { i: 'activity', x: 0, y: 2, w: 4, h: 1, minW: 4, minH: 1 },
  { i: 'tasks', x: 0, y: 3, w: 2, h: 1, minW: 1, minH: 1 },
  { i: 'nat', x: 2, y: 3, w: 2, h: 1, minW: 1, minH: 1 },
];

/** 默认磁贴占位 */
export const DEFAULT_TILE_SPAN: DashboardTileSpan = { w: 1, h: 1 };

/**
 * 判断是否为合法磁贴标识
 * @param value 待判断值
 * @returns 是否合法
 */
export const isDashboardTileId = (value: string): value is DashboardTileId =>
  Object.prototype.hasOwnProperty.call(TILE_LABELS, value);

/**
 * 计算磁贴内容层级
 * @param span 磁贴占位
 * @returns 内容层级
 */
export const getTileContentLevel = (
  span: DashboardTileSpan,
): DashboardTileContentLevel => {
  if (span.w <= 1 && span.h <= 1) {
    return 'compact';
  }
  if (span.h >= 2 || span.w >= 3) {
    return 'detailed';
  }
  return 'summary';
};

/**
 * 判断是否为窄磁贴
 * @param span 磁贴占位
 * @returns 是否窄磁贴
 */
export const isNarrowTile = (span: DashboardTileSpan): boolean => span.w <= 1;

/**
 * 获取可见磁贴
 * @param hidden 隐藏磁贴
 * @returns 可见磁贴
 */
export const getVisibleTileIds = (
  hidden: DashboardTileId[],
): DashboardTileId[] => {
  const hiddenSet = new Set(hidden);
  return (Object.keys(TILE_LABELS) as DashboardTileId[]).filter(
    (id) => !hiddenSet.has(id),
  );
};

/**
 * 判断磁贴是否可添加
 * @param hidden 隐藏磁贴
 * @param id 磁贴标识
 * @returns 是否可添加
 */
export const canAddTile = (
  hidden: DashboardTileId[],
  id: DashboardTileId,
): boolean => isDashboardTileId(id) && hidden.includes(id);

/**
 * 判断磁贴是否可移除
 * 至少保留一个可见磁贴，避免仪表盘空白
 * @param hidden 隐藏磁贴
 * @param id 磁贴标识
 * @returns 是否可移除
 */
export const canRemoveTile = (
  hidden: DashboardTileId[],
  id: DashboardTileId,
): boolean =>
  isDashboardTileId(id) &&
  !hidden.includes(id) &&
  getVisibleTileIds(hidden).length > 1;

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

  return items.map((item) => {
    // 活动磁贴独占整行，避免日历被压缩后与其他磁贴内容互相覆盖
    const width =
      item.i === 'activity'
        ? DASHBOARD_COLUMNS
        : Math.min(item.w, DASHBOARD_COLUMNS);
    let y = 0;
    let x = 0;
    let placed = false;

    while (!placed) {
      for (x = 0; x <= DASHBOARD_COLUMNS - width; x += 1) {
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
    return {
      ...item,
      x,
      y,
      w: width,
      minW: item.i === 'activity' ? DASHBOARD_COLUMNS : item.minW,
    };
  });
};
