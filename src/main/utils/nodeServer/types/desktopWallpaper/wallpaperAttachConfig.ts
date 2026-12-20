import type {
  WallpaperLayerHealth,
  RecoveryStats,
  PowerStatus,
} from '../../../../types/native';
import { TaskbarAccentState } from '../../../../types/native';
import type { PauseReason } from '../../../desktopWindow/monitorManager';

// info 壁纸主题风格类型
export type WallpaperPatternType = 'pure' | 'macos';

// info 壁纸性能模式类型
export type WallpaperPerformanceModeType = 'normal' | 'extreme' | 'powerSaving';

// info 音频可视化七彩主题色特殊标识
export const VISUALIZATION_THEME_RAINBOW = 'rainbow';

// info 音频可视化默认主题色
export const DEFAULT_VISUALIZATION_THEME_COLOR = '#ffffff';

// info 音频可视化默认渐变色第二颜色
export const DEFAULT_VISUALIZATION_GRADIENT_COLOR = '#8fe9ff';

// info 壁纸窗口附加配置 - 对应原生模块 web.attach() 的用户可配置项
export type WallpaperAttachConfigType = {
  // info 音频可视化主题色（十六进制颜色或 rainbow 七彩）
  visualizationThemeColor: string;
  // info 是否开启主题渐变色
  visualizationThemeGradientEnabled: boolean;
  // info 主题渐变色第二颜色
  visualizationThemeGradientColor: string;
  // info 壁纸置于桌面图标上方
  aboveIcons: boolean;
  // info 转发鼠标输入到壁纸窗口
  forwardMouseInput: boolean;
  // info 转发键盘输入到壁纸窗口
  forwardKeyboardInput: boolean;
  // info 鼠标过滤模式
  mouseFilter: boolean;
  // info Win11圆角偏好 (0=默认 1=不圆角 2=小圆角 3=更小圆角)
  cornerPreference: number;
  // info 窗口透明度 0-255
  windowTransparency: number;
  // info 壁纸主题风格 (pure=纯壁纸 macos=MacOS风格)
  wallpaperPattern: WallpaperPatternType;
  // info 壁纸性能模式
  performanceMode: WallpaperPerformanceModeType;
  // info F2 窗口覆盖检测开关
  smartPerformance: boolean;
  // info F2 检测间隔(ms)
  smartPerformanceInterval: number;
  // info F2 覆盖阈值(0-1)
  smartPerformanceThreshold: number;
  // info F3 空闲暂停开关
  idlePause: boolean;
  // info F3 空闲阈值(秒)
  idlePauseThreshold: number;
  // info F4 节电模式暂停开关
  batterySaverPause: boolean;
  // info F5 锁屏暂停开关
  lockScreenPause: boolean;
  // info F7 壁纸进程音量(0-1)
  wallpaperVolume: number;
  // info F7 壁纸进程静音
  wallpaperMuted: boolean;
  // info F8 任务栏透明化开关
  taskbarAccent: boolean;
  // info F8 任务栏透明化状态
  taskbarAccentState: TaskbarAccentState;
  // info F8 任务栏透明化颜色(ABGR)
  taskbarAccentColor: number;
  // info 是否启用任务栏内边距(壁纸是否避开任务栏)
  taskbarInsetsEnabled: boolean;
  // info 快捷键是否对全部壁纸窗口生效
  shortcutScopeAll: boolean;
  // info 快捷键指定生效的壁纸窗口通信ID列表
  shortcutScopeWindows: string[];
  // info 最后修改时间
  updateTime?: number;
  // info 创建时间
  createTime?: number;
};

// info 壁纸窗口附加配置默认值
export const DefaultWallpaperAttachConfig: WallpaperAttachConfigType = {
  visualizationThemeColor: DEFAULT_VISUALIZATION_THEME_COLOR,
  visualizationThemeGradientEnabled: false,
  visualizationThemeGradientColor: DEFAULT_VISUALIZATION_GRADIENT_COLOR,
  aboveIcons: true,
  forwardMouseInput: false,
  forwardKeyboardInput: true,
  mouseFilter: false,
  cornerPreference: 1,
  windowTransparency: 255,
  wallpaperPattern: 'macos',
  performanceMode: 'normal',
  smartPerformance: false,
  smartPerformanceInterval: 3000,
  smartPerformanceThreshold: 0.95,
  idlePause: false,
  idlePauseThreshold: 300,
  batterySaverPause: false,
  lockScreenPause: false,
  wallpaperVolume: 1.0,
  wallpaperMuted: false,
  taskbarAccent: false,
  taskbarAccentState: TaskbarAccentState.Fluent,
  taskbarAccentColor: 0,
  // info 默认启用任务栏内边距，保持原有行为
  taskbarInsetsEnabled: true,
  // info 默认对全部壁纸窗口生效
  shortcutScopeAll: true,
  shortcutScopeWindows: [],
};

// info 音量诊断结果类型
export type VolumeDiagnosticResult = {
  // info 壁纸渲染进程PID列表
  pids: number[];
  // info 各进程音量(与pids一一对应, -1表示获取失败)
  volumes: number[];
  // info 各进程静音状态(与pids一一对应)
  mutes: boolean[];
};

// info 诊断操作请求类型
export type WallpaperDiagnosticRequest = {
  // info 诊断操作类型
  action:
    | 'healthCheck'
    | 'recoveryStats'
    | 'forceRecovery'
    | 'refreshZOrder'
    | 'explorerPid'
    | 'fullScreenStatus'
    | 'powerStatus'
    | 'idleTime'
    | 'activePauseReasons'
    | 'volumeStatus';
};

// info 诊断操作响应类型
export type WallpaperDiagnosticResponse =
  | { action: 'healthCheck'; data: WallpaperLayerHealth | null }
  | { action: 'recoveryStats'; data: RecoveryStats | null }
  | { action: 'forceRecovery'; data: boolean }
  | { action: 'refreshZOrder'; data: boolean }
  | { action: 'explorerPid'; data: number }
  | { action: 'fullScreenStatus'; data: boolean }
  | { action: 'powerStatus'; data: PowerStatus | null }
  | { action: 'idleTime'; data: number }
  | { action: 'activePauseReasons'; data: PauseReason[] }
  | { action: 'volumeStatus'; data: VolumeDiagnosticResult };

// info 窗口重建请求类型
export type WallpaperRebuildWindowRequest = {
  // info 是否立即重建
  immediate?: boolean;
};

// info 窗口重建响应类型
export type WallpaperRebuildWindowResponse = {
  // info 是否成功触发重建
  success: boolean;
  // info 重建的窗口数量
  windowCount: number;
};
