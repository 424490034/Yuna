import type { WebContents } from 'electron';

// info Edge 页面 IPC 通道常量（不注册到 IpcMainKey，对齐 TerminalIpcBridge）
export const EDGE_IPC_CHANNEL = {
  // info main → renderer 通道
  TAB_SWITCH: 'edge:switch-tab',      // info P2-3 新增：切换到指定 tab
  TAB_CLOSE: 'edge:close-tab',        // info P2-3 新增：关闭指定 tab
  TAB_CREATE: 'edge:create-tab',      // info P2-3 新增：创建新 tab
} as const;

// info 控制通道（register/unregister，使用 invoke/handle）
export const EDGE_CONTROL_CHANNEL = {
  REGISTER_SESSION: 'edge:register-session',
  UNREGISTER_SESSION: 'edge:unregister-session',
  // info F37 BLK-4 修复：新增导航/销毁事件通知通道
  NAVIGATION_OCCURRED: 'edge:navigation-occurred',
  WEBVIEW_DESTROYED: 'edge:webview-destroyed',
  // info 新内核：视图注册上报通道（供 EdgeViewRegistry 接收）
  VIEW_REGISTER: 'edge:view-register',
} as const;

// info 会话与标签页映射条目（conversationId === tabId，二级映射）
export interface SessionMapping {
  // info BrowserWindow 引用（多窗口隔离）
  window: import('electron').BrowserWindow;
  // info 当前活跃标签页的 webContents（conversationId === tabId，1:1 对应）
  activeWebContents: WebContents;
  // info webview 的真实 webContentsId
  // info 由渲染进程在 webview 就绪后通过 edge:update-webview-contents 更新
  webviewWebContentsId?: number;
}

// info 注册会话请求参数
export interface RegisterSessionParams {
  // info 会话 ID（=== tabId）
  conversationId: string;
  // info 标签页 ID（=== conversationId）
  tabId: string;
  // info webview 的 webContentsId
  webContentsId?: number;
}

// info 注销会话请求参数
export interface UnregisterSessionParams {
  // info 会话 ID
  conversationId: string;
}
