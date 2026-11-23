// info 电脑控制只读后端的公共类型：平台、权限、显示器、窗口、截图与可访问性节点
// info 坐标统一使用物理像素，避免多显示器缩放下截图、窗口与控件树坐标不一致

/** 桌面平台标识 */
export type DesktopPlatform = 'win32' | 'darwin' | 'linux' | 'other';

/** 后端种类 */
export type DesktopBackendKind = 'windows' | 'macos' | 'linux' | 'wayland' | 'unsupported';

/** 权限探测状态 */
export type DesktopPermissionStatus =
  | 'granted'
  | 'denied'
  | 'unavailable'
  | 'unsupported'
  | 'unknown';

/** 平面矩形（本后端统一为物理像素） */
export interface DesktopRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 显示器信息 */
export interface DesktopDisplay {
  id: string;
  index: number;
  label: string;
  primary: boolean;
  bounds: DesktopRect;
  workArea: DesktopRect;
  scaleFactor: number;
}

/** 会话与锁屏状态 */
export interface DesktopScreenState {
  sessionId: number | null;
  sessionActive: boolean | null;
  screenLocked: boolean | null;
  secureDesktop: boolean | null;
  inputDesktopName: string | null;
  inputDesktopError: number | null;
  foregroundHandle: number | null;
}

/** 电脑控制安全策略 */
export interface DesktopControlPolicy {
  approvalKey: 'computer.control';
  defaultDecision: 'always-ask';
  inputActionsImplemented: boolean;
  interactiveSession: boolean;
  controlAllowed: boolean;
  refusalReason: string | null;
}

/** 能力探测结果 */
export interface DesktopCapabilities {
  backend: DesktopBackendKind;
  platform: DesktopPlatform;
  capturePermission: DesktopPermissionStatus;
  windowPermission: DesktopPermissionStatus;
  axPermission: DesktopPermissionStatus;
  displayCount: number;
  screenState: DesktopScreenState;
  controlPolicy: DesktopControlPolicy;
  hints: string[];
  /** 明确跳过的能力及原因，未接入平台必须列出 */
  skipped?: DesktopSkippedFeature[];
  probedAt: string;
}

/** 窗口信息 */
export interface DesktopWindow {
  id: string;
  handle: number;
  displayId: string;
  title: string;
  className: string;
  processId: number;
  processName: string;
  processPath: string | null;
  bounds: DesktopRect;
  minimized: boolean;
  active: boolean;
  /** 是否在屏幕上（最小化或位于其他空间时为 false），未知时省略 */
  onScreen?: boolean;
  /** 是否被前置窗口完全遮挡，未知时为 false */
  covered?: boolean;
}

/** 无法读取或未接入的能力项 */
export interface DesktopSkippedFeature {
  /** 能力标识 */
  feature: string;
  /** 跳过原因 */
  reason: string;
}

/** 运行中的应用（按进程聚合其窗口） */
export interface DesktopApplication {
  processId: number;
  name: string;
  windowIds: string[];
  titles: string[];
}

/** 截图请求 */
export interface DesktopCaptureRequest {
  displayId?: string;
  region?: DesktopRect | null;
  outputPath?: string;
}

/** 截图结果 */
export interface DesktopCapture {
  displayId: string;
  path: string;
  width: number;
  height: number;
  coordinateWidth: number;
  coordinateHeight: number;
  region: DesktopRect | null;
  screenState: DesktopScreenState;
  notice: string | null;
}

/** 打开应用请求 */
export interface DesktopOpenRequest {
  /** 目标：应用名、可执行文件路径或文档路径 */
  target: string;
  /** 指定打开应用（可选） */
  app?: string;
}

/** 打开应用结果 */
export interface DesktopOpenResult {
  /** 是否已发起启动 */
  launched: boolean;
  /** 平台后端种类 */
  backend: DesktopBackendKind;
  /** 启动命令名 */
  command: string;
  /** 启动进程 pid（无法取得时为 null） */
  processId: number | null;
  /** 说明（权限或等待窗口提示） */
  note: string | null;
}

/** 可访问性节点 */
export interface DesktopAxNode {
  ref: string;
  windowId: string;
  role: string;
  nativeRole: string;
  name: string;
  automationId: string;
  className: string;
  value: string | null;
  bounds: DesktopRect;
  enabled: boolean;
  offscreen: boolean;
  childCount: number;
  depth: number;
}

/** 可访问性快照或查询结果 */
export interface DesktopAxSnapshot {
  windowId: string;
  windowTitle: string;
  nodes: DesktopAxNode[];
  text: string;
  truncated: boolean;
}
