import {
  WallpaperAttachConfigType,
  DefaultWallpaperAttachConfig,
} from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';
import type { WindowsVersionInfo } from '../../../../../../../main/types/native';

// info 计算配置项的可见性（Win10 有 bug 的配置项直接隐藏）
export const computeVisibility = (winVersion: WindowsVersionInfo | null) => {
  const isWin11 = !winVersion?.isWindows10OrLower;
  return {
    aboveIcons: true,
    forwardMouseInput: true,
    forwardKeyboardInput: true,
    mouseFilter: true,
    // info Win10 存在 bug，直接隐藏不允许配置
    cornerPreference: isWin11,
    windowTransparency: isWin11,
    // info 壁纸主题风格始终可见
    wallpaperPattern: true,
    // info 音频可视化主题色始终可见
    visualizationThemeColor: true,
    // info 壁纸性能模式始终可见
    performanceMode: true,
    // info F2 窗口覆盖检测始终可见
    smartPerformance: true,
    smartPerformanceInterval: true,
    smartPerformanceThreshold: true,
    // info F3 空闲暂停始终可见
    idlePause: true,
    idlePauseThreshold: true,
    // info F4 节电模式暂停始终可见
    batterySaverPause: true,
    // info F5 锁屏暂停始终可见
    lockScreenPause: true,
    // info F7 进程级音量控制始终可见
    wallpaperVolume: true,
    wallpaperMuted: true,
    // info F8 任务栏透明化在 Win11 22H2+ 上 SetWindowCompositionAttribute API 已失效，隐藏配置
    taskbarAccent: false,
    taskbarAccentState: false,
    taskbarAccentColor: false,
    // info 任务栏内边距开关始终可见
    taskbarInsetsEnabled: true,
    // info 快捷键配置始终可见
    shortcutScopeAll: true,
    shortcutScopeWindows: true,
  };
};

// info 计算配置项的禁用状态
export const computeDisabledState = (
  config: WallpaperAttachConfigType,
  winVersion: WindowsVersionInfo | null,
) => {
  const isWin11 = !winVersion?.isWindows10OrLower;
  // info 是否为极致模式
  const isExtremeMode = config.performanceMode === 'extreme';
  // info 是否为节能模式
  const isPowerSavingMode = config.performanceMode === 'powerSaving';

  return {
    wallpaperPattern: isPowerSavingMode,
    visualizationThemeColor: false,
    forwardMouseInput: config.aboveIcons,
    forwardKeyboardInput: config.aboveIcons,
    mouseFilter: !config.forwardMouseInput,
    cornerPreference: !isWin11 || isPowerSavingMode,
    windowTransparency: isPowerSavingMode,
    smartPerformance: isExtremeMode || isPowerSavingMode,
    smartPerformanceInterval: !config.smartPerformance || isPowerSavingMode,
    smartPerformanceThreshold: !config.smartPerformance || isPowerSavingMode,
    idlePause: isExtremeMode || isPowerSavingMode,
    idlePauseThreshold: !config.idlePause || isPowerSavingMode,
    batterySaverPause: isExtremeMode || isPowerSavingMode,
    lockScreenPause: isExtremeMode || isPowerSavingMode,
    wallpaperMuted: isPowerSavingMode,
    wallpaperVolume: config.wallpaperMuted || isPowerSavingMode,
    taskbarAccent: isPowerSavingMode,
    taskbarAccentState: !config.taskbarAccent || isPowerSavingMode,
    taskbarAccentColor: !config.taskbarAccent || isPowerSavingMode,
    // info 任务栏内边距开关始终可用，与性能模式无关
    taskbarInsetsEnabled: false,
    // info 快捷键配置始终可用，与性能模式无关
    shortcutScopeAll: false,
    shortcutScopeWindows: false,
  };
};

// info 计算配置项的强制覆盖值
export const computeForcedValues = (
  config: WallpaperAttachConfigType,
  winVersion: WindowsVersionInfo | null,
): Partial<WallpaperAttachConfigType> => {
  const forced: Partial<WallpaperAttachConfigType> = {};
  // info 极致模式强制开启自动性能保护
  if (config.performanceMode === 'extreme') {
    forced.smartPerformance = true;
    forced.idlePause = true;
    forced.batterySaverPause = true;
    forced.lockScreenPause = true;
  }
  // info aboveIcons=true时，强制关闭鼠标和键盘转发
  if (config.aboveIcons) {
    forced.forwardMouseInput = false;
    forced.forwardKeyboardInput = false;
  }
  // info forwardMouseInput=false时，强制关闭鼠标过滤
  if (!config.forwardMouseInput) {
    forced.mouseFilter = false;
  }
  // info Win10 强制走默认值
  if (winVersion?.isWindows10OrLower) {
    forced.cornerPreference = DefaultWallpaperAttachConfig.cornerPreference;
    forced.windowTransparency = DefaultWallpaperAttachConfig.windowTransparency;
  }
  return forced;
};
