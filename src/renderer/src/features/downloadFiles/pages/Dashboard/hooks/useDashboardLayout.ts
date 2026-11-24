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

/** 旧版默认布局几何（活动 2×2、任务与 NAT 各 1×2） */
const LEGACY_DEFAULT_GEOMETRY: Array<{
  /** 磁贴标识 */
  i: DashboardTileId;
  /** 起始列 */
  x: number;
  /** 起始行 */
  y: number;
  /** 宽度 */
  w: number;
  /** 高度 */
  h: number;
}> = [
  { i: 'engine', x: 0, y: 0, w: 1, h: 1 },
  { i: 'speedLimit', x: 1, y: 0, w: 1, h: 1 },
  { i: 'speedDown', x: 2, y: 0, w: 1, h: 1 },
  { i: 'speedUp', x: 3, y: 0, w: 1, h: 1 },
  { i: 'active', x: 0, y: 1, w: 2, h: 1 },
  { i: 'transfer', x: 2, y: 1, w: 2, h: 1 },
  { i: 'activity', x: 0, y: 2, w: 2, h: 2 },
  { i: 'tasks', x: 2, y: 2, w: 1, h: 2 },
  { i: 'nat', x: 3, y: 2, w: 1, h: 2 },
];

/**
 * 判断是否为旧版默认布局
 * 仅命中完整旧默认几何时才迁移，避免覆盖用户自定义布局
 * @param layout 布局列表
 * @returns 是否为旧版默认布局
 */
const isLegacyDefaultLayout = (layout: DashboardLayoutItem[]): boolean => {
  if (layout.length !== LEGACY_DEFAULT_GEOMETRY.length) {
    return false;
  }
  return LEGACY_DEFAULT_GEOMETRY.every((legacy) => {
    const item = layout.find((entry) => entry.i === legacy.i);
    return (
      item !== undefined &&
      item.x === legacy.x &&
      item.y === legacy.y &&
      item.w === legacy.w &&
      item.h === legacy.h
    );
  });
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
  // info 旧版默认布局一次性迁移到新版默认几何（活动降为一行、任务与 NAT 各两列）
  return isLegacyDefaultLayout(merged)
    ? DEFAULT_DASHBOARD_LAYOUT.map((item) => ({ ...item }))
    : merged;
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
