export { ThemeProvider, useTheme } from './ThemeContext';
export type { Theme } from './ThemeContext';

export {
  DesktopProvider,
  useDesktop,
  DesktopContext,
} from './DesktopContext';
export { ContextMenuProvider, useContextMenu } from './ContextMenuProvider';
export type {
  ContextClickPayload,
  MacMenuActionHandler,
  MacMenuActionHandlerResult,
  MacMenuItem,
} from './ContextMenuProvider';
export { DockMetricsProvider, useDockMetrics } from './DockMetricsProvider';
export {
  WindowViewModeProvider,
  useWindowViewMode,
} from './WindowViewModeProvider';
export { TickTimerProvider, useTickTimer } from './TickTimerProvider';
export {
  MacOSOpenClawStatusProvider,
  useMacOSOpenClawStatus,
} from './MacOSOpenClawStatusProvider';
export type {
  CommonFilesSortDirection,
  CommonFilesSortKey,
  CommonFilesSortState,
  DesktopAppViewMode,
  DesktopFileViewMode,
} from './WindowViewModeProvider';
