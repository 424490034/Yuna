import { useCallback, useState } from 'react';
import type { Layout } from 'react-grid-layout';
import { Storage } from '../../../../../utils/storage';
import {
  DASHBOARD_LAYOUT_KEY,
  DEFAULT_DASHBOARD_LAYOUT,
  isDashboardTileId,
  type DashboardLayoutItem,
  type DashboardTileId,
} from '../constants';

/**
 * 读取数值并限制范围
 * @param value 原始值
 * @param fallback 默认值
 * @param min 最小值
 * @param max 最大值
 * @returns 合规数值
 */
const clampNumber = (
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number => {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.round(numberValue)));
};

/** 活动磁贴最小行高 */
const ACTIVITY_MIN_HEIGHT = 2;

/**
 * 判断两个布局项是否重叠
 * @param left 布局项
 * @param right 布局项
 * @returns 是否重叠
 */
const isOverlapping = (
  left: DashboardLayoutItem,
  right: DashboardLayoutItem,
): boolean =>
  left.x < right.x + right.w &&
  right.x < left.x + left.w &&
  left.y < right.y + right.h &&
  right.y < left.y + left.h;

/**
 * 提升旧布局中的活动磁贴高度
 * 旧版本活动磁贴仅占一行，读取时提升为两行；若会与其它磁贴重叠则保持原样
 * @param layout 布局列表
 * @returns 迁移后的布局
 */
const migrateActivityHeight = (
  layout: DashboardLayoutItem[],
): DashboardLayoutItem[] => {
  const activity = layout.find((item) => item.i === 'activity');
  if (!activity || activity.h >= ACTIVITY_MIN_HEIGHT) {
    return layout;
  }
  const candidate: DashboardLayoutItem = {
    ...activity,
    h: ACTIVITY_MIN_HEIGHT,
  };
  const conflict = layout.some(
    (item) => item.i !== 'activity' && isOverlapping(candidate, item),
  );
  if (conflict) {
    return layout;
  }
  return layout.map((item) => (item.i === 'activity' ? candidate : item));
};

/**
 * 从本地存储读取布局
 * @returns 布局列表
 */
const readLayout = (): DashboardLayoutItem[] => {
  const raw: unknown = Storage.get(DASHBOARD_LAYOUT_KEY, []);
  if (!Array.isArray(raw)) {
    return DEFAULT_DASHBOARD_LAYOUT.map((item) => ({ ...item }));
  }

  const saved = new Map<DashboardTileId, DashboardLayoutItem>();
  raw.forEach((entry) => {
    if (!entry || typeof entry !== 'object') {
      return;
    }
    const record = entry as Record<string, unknown>;
    if (typeof record.i !== 'string' || !isDashboardTileId(record.i)) {
      return;
    }
    const fallback = DEFAULT_DASHBOARD_LAYOUT.find(
      (item) => item.i === record.i,
    );
    if (!fallback) {
      return;
    }
    const x = clampNumber(record.x, fallback.x, 0, 3);
    const w = clampNumber(record.w, fallback.w, 1, 4 - x);
    saved.set(record.i, {
      ...fallback,
      x,
      y: clampNumber(record.y, fallback.y, 0, 100),
      w,
      h: clampNumber(record.h, fallback.h, 1, 6),
    });
  });

  const merged = DEFAULT_DASHBOARD_LAYOUT.map(
    (item) => saved.get(item.i) ?? { ...item },
  );
  return migrateActivityHeight(merged);
};

/**
 * 仪表盘布局管理
 * @returns 布局与变更回调
 */
export const useDashboardLayout = () => {
  const [layout, setLayout] = useState<DashboardLayoutItem[]>(readLayout);

  // 替换并持久化布局
  const replaceLayout = useCallback((next: DashboardLayoutItem[]) => {
    const cloned = next.map((item) => ({ ...item }));
    setLayout(cloned);
    Storage.set(DASHBOARD_LAYOUT_KEY, cloned);
  }, []);

  // 保存拖拽与缩放后的布局
  const handleLayoutChange = useCallback((next: Layout[]) => {
    setLayout((previous) => {
      const nextMap = new Map<DashboardTileId, Layout>();
      next.forEach((item) => {
        if (isDashboardTileId(item.i)) {
          nextMap.set(item.i, item);
        }
      });

      const merged = previous.map((item) => {
        const found = nextMap.get(item.i);
        if (!found) {
          return item;
        }
        return {
          ...item,
          x: found.x,
          y: found.y,
          w: found.w,
          h: found.h,
        };
      });
      Storage.set(DASHBOARD_LAYOUT_KEY, merged);
      return merged;
    });
  }, []);

  return { layout, handleLayoutChange, replaceLayout };
};
