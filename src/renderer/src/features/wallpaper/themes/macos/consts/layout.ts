/**
 * 桌面布局常量（单一事实来源，收口三处重复定义）。
 *
 * 菜单栏高度取 Tahoe 30pt（WacOS menubar.rs:57）；竖排宽度沿用现有 72。
 * InternalAppWindow 的 safeArea、useMenuBarPopupLayout 的弹窗定位、
 * MenuBarLayout 的壳高度都必须从这里引用。
 */
export const MENU_BAR_HORIZONTAL_HEIGHT = 30;
export const MENU_BAR_VERTICAL_WIDTH = 72;
/** Dock 与屏幕边缘的间距 */
export const DOCK_EDGE_GAP = 12;
