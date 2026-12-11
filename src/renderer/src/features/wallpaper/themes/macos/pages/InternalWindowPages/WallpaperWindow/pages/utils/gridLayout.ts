/** 网格横向内边距（与 GridScroll 左右 padding 一致） */
export const GRID_PADDING_X = 24;

/** 行间距（虚拟行底部留白，参与行高估算与测量） */
export const ROW_GAP = 24;

/** 单张卡片高度估算值（用于虚拟滚动首帧定位，实际以 measureElement 测量为准） */
export const CARD_ESTIMATE_HEIGHT = 300;

/** 虚拟行估算高度（卡片高度 + 行间距） */
export const ROW_ESTIMATE_HEIGHT = CARD_ESTIMATE_HEIGHT + ROW_GAP;

/** 列数映射：与 antd 栅格断点一致（xs 1 / sm 2 / md 3 / lg 4 / xl 4 / xxl 6） */
export const resolveGridColumns = (width: number): number => {
  if (width >= 1600) return 6;
  if (width >= 992) return 4;
  if (width >= 768) return 3;
  if (width >= 576) return 2;
  return 1;
};

/** 将一维壁纸列表按列数切分为行（供虚拟滚动逐行渲染） */
export function splitIntoRows<T>(items: T[], columns: number): T[][] {
  // info 列数下限保护，避免除零或空行
  const safeColumns = Math.max(1, Math.floor(columns));
  const rows: T[][] = [];
  for (let index = 0; index < items.length; index += safeColumns) {
    rows.push(items.slice(index, index + safeColumns));
  }
  return rows;
}
