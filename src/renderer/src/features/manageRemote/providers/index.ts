// info 导出综合管理设置Provider和hook
export {
  ManageSettingsProvider,
  useManageSettings,
} from './ManageSettingsContext';

// info 导出桌面Provider和hook
export {
  DesktopProvider,
  useDesktop,
  DesktopContext,
} from './DesktopContext';
export type { InternalAppParams, DesktopContextType } from './DesktopContext';

// info 导出右键菜单Provider和hook
export { ContextMenuProvider, useContextMenu } from './ContextMenuContext';
export type {
  ContextClickPayload,
  MacMenuActionHandler,
  MacMenuActionHandlerResult,
} from './ContextMenuContext';

// info 导出主题Provider和hook
export { ThemeProvider, useTheme } from './ThemeContext';
export type { Theme } from './ThemeContext';

// info 导出Dock度量Provider和hook
export { DockMetricsProvider, useDockMetrics } from './DockMetricsContext';

// info 导出窗口查看方式Provider和hook
export {
  WindowViewModeProvider,
  useWindowViewMode,
} from './WindowViewModeContext';
export type {
  CommonFilesSortDirection,
  CommonFilesSortKey,
  CommonFilesSortState,
  DesktopAppViewMode,
  DesktopFileViewMode,
} from './WindowViewModeContext';

// info 导出定时器Provider和hook
export { TickTimerProvider, useTickTimer } from './TickTimerContext';

// info 导出OpenClaw状态Provider和hook
export { OpenClawStatusProvider, useOpenClawStatus } from './OpenClawStatusContext';

// info 导出壁纸媒体配置Provider和hook
export {
  WallpaperMediaConfigProvider,
  useWallpaperMediaConfigContext,
} from './WallpaperMediaConfigContext';

