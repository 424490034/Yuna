// info ChatShell 布局常量 - 定义三栏布局的宽度约束

// info 左侧会话列表宽度约束
export const SIDEBAR_PANE_MIN_WIDTH = 200;
export const SIDEBAR_PANE_MAX_WIDTH = 360;
export const SIDEBAR_PANE_DEFAULT_WIDTH = 260;
// info 左侧面板拖拽折叠阈值（向左拖超过此距离则折叠）
export const SIDEBAR_PANE_COLLAPSE_DRAG_THRESHOLD = 180;

// info 右侧面板宽度约束
export const RIGHT_PANE_MIN_WIDTH = 280;
export const RIGHT_PANE_MAX_WIDTH = 720;
export const RIGHT_PANE_DEFAULT_WIDTH = 360;
// info 右侧面板拖拽关闭阈值（向右拖超过此距离则关闭）
export const RIGHT_PANE_CLOSE_DRAG_OVERSHOOT = 80;

// info 中心区域最小宽度
export const CENTER_MIN_WIDTH = 360;

// info localStorage 存储键
export const CHAT_SHELL_STORAGE_KEYS = {
  // info 左侧面板宽度
  sidebarWidth: 'CHAT_SHELL_SIDEBAR_WIDTH',
  // info 左侧面板是否展开
  sidebarOpen: 'CHAT_SHELL_SIDEBAR_OPEN',
  // info 右侧面板宽度
  rightPaneWidth: 'CHAT_SHELL_RIGHT_PANE_WIDTH',
  // info 右侧面板是否展开
  rightPaneOpen: 'CHAT_SHELL_RIGHT_PANE_OPEN',
} as const;

// info 面板位置类型
export type PanePosition = 'left' | 'right';

// info 右侧面板布局模式
export type RightPaneLayoutMode = 'closed' | 'docked' | 'maximized';
