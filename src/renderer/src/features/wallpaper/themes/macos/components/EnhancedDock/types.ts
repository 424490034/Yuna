import { DockItem, DockPosition, IconSize } from '../../consts/dock';

// info 可收纳Dock分组类型
export type OverflowDockGroup = 'quick' | 'temporary';

// info 可收纳Dock项
export type OverflowDockItem = {
  group: OverflowDockGroup;
  item: DockItem;
};

// info Dock溢出拆分入参
export type UseDockOverflowSplitParams = {
  quickDockItems: DockItem[];
  temporaryDockItems: DockItem[];
  iconSize: IconSize;
  dockPosition: DockPosition;
  safeDockMainSize: number;
  fullDockMainSize?: number;
  fixedDockMainSize?: number;
};

// info Dock溢出拆分结果
export type UseDockOverflowSplitResult = {
  visibleQuickDockItems: DockItem[];
  collapsedQuickDockItems: DockItem[];
  visibleTemporaryDockItems: DockItem[];
  collapsedTemporaryDockItems: DockItem[];
  hasCollapsedItems: boolean;
  canShowFullDock: boolean;
};
