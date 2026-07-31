// info QuickPanel 高度计算工具
// info 基于 Cherry Studio heights.ts 迁移

// info 列表项高度（像素）
export const QUICK_PANEL_ITEM_HEIGHT = 31;

// info 面板顶部安全边距（像素）
export const QUICK_PANEL_SAFE_MARGIN = 8;

// info 默认非列表面板 chrome 高度
const READONLY_CHROME_HEIGHT = 50;
const DEFAULT_CHROME_HEIGHT = 98;

// info 从计算样式中读取 body 的 padding 和 border 垂直空间
export function getQuickPanelBodyVerticalSpace(style: CSSStyleDeclaration): number {
  return [
    style.paddingTop,
    style.paddingBottom,
    style.borderTopWidth,
    style.borderBottomWidth,
  ].reduce((total, value) => total + (Number.parseFloat(value) || 0), 0);
}

// info 高度计算选项
export interface QuickPanelHeightOptions {
  isVisible: boolean;
  collapsed: boolean;
  readOnly: boolean;
  pageSize: number;
  // info 固定在底部的行数（不参与虚拟列表滚动）
  fixedItemCount?: number;
  itemCount: number;
  // info 可用高度上限（仅 fill/home 模式使用）
  availableHeight: number | null;
  // info fill/home 模式：内容高度以可用高度为上限
  fill?: boolean;
  // info 运行时测量的 footer + body chrome 高度
  chromeHeight?: number;
}

// info 高度计算结果
export interface QuickPanelHeights {
  // info 面板外层 maxHeight
  panelMaxHeight: number;
  // info 虚拟列表滚动区域高度
  listHeight: number;
}

// info 计算面板和列表高度
// info fill/home 模式：内容高度适配可用空间；docked 模式：固定高度
export function getQuickPanelHeights({
  isVisible,
  collapsed,
  readOnly,
  pageSize,
  fixedItemCount = 0,
  itemCount,
  availableHeight,
  fill = false,
  chromeHeight: measuredChromeHeight,
}: QuickPanelHeightOptions): QuickPanelHeights {
  const defaultChromeHeight = readOnly ? READONLY_CHROME_HEIGHT : DEFAULT_CHROME_HEIGHT;
  const chromeHeight =
    fill && !readOnly && measuredChromeHeight != null
      ? measuredChromeHeight
      : defaultChromeHeight;
  const fixedItemsHeight = fixedItemCount * QUICK_PANEL_ITEM_HEIGHT;
  const effectiveChromeHeight = chromeHeight + fixedItemsHeight;
  const scrollablePageSize = Math.max(0, pageSize - fixedItemCount);

  if (!isVisible) return { panelMaxHeight: 0, listHeight: 0 };
  if (collapsed)
    return { panelMaxHeight: defaultChromeHeight + fixedItemsHeight, listHeight: 0 };

  const listContentHeight =
    Math.min(scrollablePageSize, itemCount) * QUICK_PANEL_ITEM_HEIGHT;
  const contentHeight = effectiveChromeHeight + listContentHeight;

  if (fill && availableHeight != null) {
    const minimumPanelHeight =
      effectiveChromeHeight + (itemCount > 0 ? QUICK_PANEL_ITEM_HEIGHT : 0);
    const panelMaxHeight = Math.max(
      minimumPanelHeight,
      Math.min(contentHeight, availableHeight),
    );
    const listHeight = Math.min(
      listContentHeight,
      Math.max(0, panelMaxHeight - effectiveChromeHeight),
    );
    return { panelMaxHeight, listHeight };
  }

  return {
    panelMaxHeight:
      scrollablePageSize * QUICK_PANEL_ITEM_HEIGHT + effectiveChromeHeight,
    listHeight: listContentHeight,
  };
}