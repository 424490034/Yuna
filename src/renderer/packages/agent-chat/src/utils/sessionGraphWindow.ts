/**
 * sessionGraphWindow — 分支树横向 lane 窗口纯函数。
 */

/** lane 列窗口（超宽图仅显示选中附近，两侧以省略标记） */
export interface LaneWindow {
  /** 起始列（含） */
  start: number;
  /** 结束列（不含） */
  end: number;
  /** 左侧是否有省略列 */
  left: boolean;
  /** 右侧是否有省略列 */
  right: boolean;
}

/**
 * 计算横向 lane 窗口。
 * @param total 总列数
 * @param focus 选中行所在列
 * @param maxColumns 可视列数上限
 * @returns 窗口范围与省略标记
 */
export function windowLaneRange(total: number, focus: number, maxColumns: number): LaneWindow {
  const room = Math.max(1, Math.floor(maxColumns));
  if (total <= room) {
    return { start: 0, end: total, left: false, right: false };
  }
  if (room <= 2) {
    const only = Math.min(Math.max(0, focus), total - 1);
    return {
      start: only,
      end: only + 1,
      left: only > 0,
      right: only < total - 1,
    };
  }
  const inner = room - 2;
  const centered = Math.max(0, Math.floor(focus) - Math.floor(inner / 2));
  const start = Math.min(centered, Math.max(0, total - inner));
  const end = Math.min(total, start + inner);
  return { start, end, left: start > 0, right: end < total };
}
