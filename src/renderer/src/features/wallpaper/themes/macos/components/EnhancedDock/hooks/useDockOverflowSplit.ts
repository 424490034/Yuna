import { useMemo } from 'react';
import { DOCK_GAP, DOCK_ICON_CONTAINER_WIDTH } from '../consts';
import {
  OverflowDockItem,
  UseDockOverflowSplitParams,
  UseDockOverflowSplitResult,
} from '../types';

// info 根据分组筛选Dock项
const filterDockItemsByGroup = (
  items: OverflowDockItem[],
  group: OverflowDockItem['group'],
) => items.filter((item) => item.group === group).map((item) => item.item);

// info 使用Dock主轴尺寸拆分快捷应用与临时应用
export const useDockOverflowSplit = ({
  quickDockItems,
  temporaryDockItems,
  iconSize,
  safeDockMainSize,
  fullDockMainSize,
  fixedDockMainSize,
}: UseDockOverflowSplitParams): UseDockOverflowSplitResult => {
  return useMemo(() => {
    if (!Number.isFinite(safeDockMainSize) || safeDockMainSize <= 0) {
      return {
        visibleQuickDockItems: quickDockItems,
        collapsedQuickDockItems: [],
        visibleTemporaryDockItems: temporaryDockItems,
        collapsedTemporaryDockItems: [],
        hasCollapsedItems: false,
        canShowFullDock: true,
      };
    }

    if (fullDockMainSize && fullDockMainSize <= safeDockMainSize) {
      return {
        visibleQuickDockItems: quickDockItems,
        collapsedQuickDockItems: [],
        visibleTemporaryDockItems: temporaryDockItems,
        collapsedTemporaryDockItems: [],
        hasCollapsedItems: false,
        canShowFullDock: true,
      };
    }

    const availableOverflowMainSize = Math.max(
      0,
      safeDockMainSize - (fixedDockMainSize ?? 0),
    );
    const dockItems = [
      ...quickDockItems.map<OverflowDockItem>((item) => ({
        group: 'quick',
        item,
      })),
      ...temporaryDockItems.map<OverflowDockItem>((item) => ({
        group: 'temporary',
        item,
      })),
    ];
    const itemMainSize = DOCK_ICON_CONTAINER_WIDTH[iconSize];
    const visibleItems: OverflowDockItem[] = [];
    const collapsedItems: OverflowDockItem[] = [];
    let usedMainSize = 0;

    dockItems.forEach((dockItem) => {
      const nextMainSize =
        usedMainSize === 0
          ? itemMainSize
          : usedMainSize + DOCK_GAP + itemMainSize;

      if (nextMainSize <= availableOverflowMainSize) {
        visibleItems.push(dockItem);
        usedMainSize = nextMainSize;
        return;
      }

      collapsedItems.push(dockItem);
    });

    return {
      visibleQuickDockItems: filterDockItemsByGroup(visibleItems, 'quick'),
      collapsedQuickDockItems: filterDockItemsByGroup(collapsedItems, 'quick'),
      visibleTemporaryDockItems: filterDockItemsByGroup(
        visibleItems,
        'temporary',
      ),
      collapsedTemporaryDockItems: filterDockItemsByGroup(
        collapsedItems,
        'temporary',
      ),
      hasCollapsedItems: collapsedItems.length > 0,
      canShowFullDock: false,
    };
  }, [
    quickDockItems,
    temporaryDockItems,
    iconSize,
    safeDockMainSize,
    fullDockMainSize,
    fixedDockMainSize,
  ]);
};
