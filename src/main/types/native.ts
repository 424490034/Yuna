// info 壁纸层健康状态
export interface WallpaperLayerHealth {
  isWorkerWValid: boolean;
  isProgmanValid: boolean;
  isShellDLLDefViewValid: boolean;
  windowCount: number;
  isRaisedDesktop: boolean;
  isWindows10OrLower: boolean;
}

// info 恢复统计
export interface RecoveryStats {
  consecutiveFailures: number;
  totalRecoveries: number;
  lastErrorTime: number;
  isInRecovery: boolean;
  currentAttempts: number;
  maxAttempts: number;
  healthCheckRunning: boolean;
  healthCheckIntervalMs: number;
}

// info Windows 版本信息
export interface WindowsVersionInfo {
  major: number;
  minor: number;
  build: number;
  isWindows10OrLower: boolean;
  isRaisedDesktop: boolean;
}

// info attach 选项
export interface AttachOptions {
  transparent: boolean;
  x: number;
  y: number;
  widthPx: number;
  heightPx: number;
  forwardMouseInput: boolean;
  forwardKeyboardInput: boolean;
  mouseFilter: boolean;
  preferIconWorkerW: boolean;
  // info 是否将壁纸窗口放到桌面图标上面
  aboveIcons?: boolean;
  // info 是否跳过原生层持续监控注册
  skipNativeMonitoring?: boolean;
}

// info 用户通知状态
export interface NotificationState {
  // info 原始状态值
  state: number;
  // info 是否有全屏应用运行
  isFullScreen: boolean;
  // info 是否处于忙碌状态
  isBusy: boolean;
  // info 是否处于演示模式
  isPresentation: boolean;
}

// info 系统电源状态
export interface PowerStatus {
  // info 交流电源状态: 0=离线, 1=在线, 255=未知
  acPower: number;
  // info 电池百分比: 0-100, 255=未知
  batteryPercent: number;
  // info 是否处于节电模式
  isBatterySaver: boolean;
  // info 是否正在充电
  isCharging: boolean;
  // info 电池剩余时间（秒）, -1=未知
  batteryLifeTime: number;
  // info 电池充满时间（秒）, -1=未知
  batteryFullLifeTime: number;
}

// info 增强窗口覆盖检测结果
export interface DisplayCoverageResult {
  // info 显示器是否被窗口覆盖
  isCovered: boolean;
  // info 覆盖窗口类名
  className?: string;
  // info 覆盖窗口标题
  title?: string;
  // info 覆盖窗口进程ID
  pid?: number;
}

// info 任务栏应用信息
export interface TaskbarAppInfo {
  // info 窗口句柄
  hwnd: number;
  // info 窗口标题
  title: string;
  // info 进程ID
  processId: number;
  // info 可执行文件完整路径
  executablePath: string;
  // info 可执行文件名称
  executableName: string;
  // info 应用展示名称（取自exe版本信息FileDescription，如"网易云音乐"）
  appName: string;
  // info 窗口类名
  className: string;
  // info 是否最小化
  isMinimized: boolean;
  // info 是否可见
  isVisible: boolean;
}

// info 任务栏应用枚举选项
export interface TaskbarAppsOptions {
  // info 是否包含应用图标
  includeIcon?: boolean;
  // info 是否包含窗口缩略图
  includeThumbnail?: boolean;
  // info 图标尺寸
  iconSize?: number;
  // info 缩略图宽度
  thumbnailWidth?: number;
  // info 缩略图高度
  thumbnailHeight?: number;
}

// info 任务栏应用缩略图结果
export interface TaskbarAppThumbnailResult {
  // info 是否获取成功
  ok: boolean;
  // info 缩略图宽度
  width: number;
  // info 缩略图高度
  height: number;
  // info 缩略图PNG数据
  data?: Buffer;
}

// info 任务栏应用操作结果
export interface TaskbarAppActionResult {
  // info 是否操作成功
  ok: boolean;
}

// info 任务栏强调样式枚举
export enum TaskbarAccentState {
  // info 禁用（默认）
  Disabled = 0,
  // info 渐变色
  Gradient = 1,
  // info 透明渐变
  TransparentGradient = 2,
  // info 模糊（Acrylic）
  BlurBehind = 3,
  // info Fluent Design
  Fluent = 4,
}
