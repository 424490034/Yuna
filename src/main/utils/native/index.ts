// info 原生模块统一 re-export 入口

// info 蓝牙
export {
  bluetoothScan,
  bluetoothConnect,
  bluetoothDisconnect,
  bluetoothDeviceInfo,
  bluetoothConnected,
  bluetoothWatcherStart,
  bluetoothWatcherStop,
  bluetoothEnabled,
  bluetoothSetEnabled,
} from './bluetooth';

// info 剪贴板
export {
  startClipboardListener,
  stopClipboardListener,
  getClipboardImage,
  writeClipboardFiles,
  writeClipboardImage,
} from './clipboard';

// info 麦克风
export { getMicStatus, setMicVolume } from './microphone';

// info 显示器
export { setMonitorState, getMonitorState } from './monitor';

// info 网络
export { getNetworkInterfaces } from './network';

// info 正在播放
export {
  getNowPlaying,
  pausePlayback,
  resumePlayback,
  togglePlayback,
  nextTrack,
  previousTrack,
} from './nowPlaying';

// info 系统性能
export {
  getCpuUsage,
  getMemoryUsage,
  getNetworkSpeed,
  getDiskUsage,
  getGpuUsage,
} from './performance';

// info 电源
export { setPowerAwake, isPowerAwake } from './power';

// info 语音识别
export {
  startRealTimeRecognition,
  stopRealTimeRecognition,
  recognizeAudioFile,
  getSpeechSupport,
} from './speech';

// info 无线网络
export {
  wlanScan,
  wlanScanStream,
  wlanConnect,
  wlanDisconnect,
  wlanNetworkInfo,
  wlanSetScanConfig,
  wlanConnected,
  wlanWatcherStart,
  wlanWatcherStop,
  wlanEnabled,
  wlanSetEnabled,
} from './wlan';

// info 截图
export { captureScreen, enumerateWindows } from './capture';
export type {
  CaptureScreenResult,
  CaptureScreenOptions,
  RawWindowRect,
  EnumerateWindowsBounds,
} from './capture';

// info 任务栏
export { getTaskbarInfo, setTaskbarAutoHide } from './taskbar';
export type { TaskbarInfo, TaskbarAutoHideResult } from './taskbar';

// info 图标提取
export { extractIconPng, extractIconsPng } from './icon';
