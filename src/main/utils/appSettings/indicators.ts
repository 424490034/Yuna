import WindowClass from '../nodeServer/mainWindow';
import { setTraySpeedText } from '../tray/status';
import { getAppSettingsSnapshot } from './runtime';

/** 指标更新所需的精简任务字段 */
interface IndicatorTask {
  /** 任务状态 */
  status: string;
  /** 总字节数 */
  totalLength: number;
  /** 已完成字节数 */
  completedLength: number;
}

/** 指标更新输入 */
export interface AppIndicatorInput {
  /** 任务快照 */
  tasks: IndicatorTask[];
  /** 全局下载速度（字节/秒） */
  downloadSpeed: number;
  /** 全局上传速度（字节/秒） */
  uploadSpeed: number;
}

/** 速度单位 */
const SPEED_UNITS = ['B/s', 'KB/s', 'MB/s', 'GB/s', 'TB/s'];

/** 格式化速度文本 */
export const formatSpeed = (bytesPerSecond: number): string => {
  const value = Number.isFinite(bytesPerSecond) ? Math.max(0, bytesPerSecond) : 0;
  if (value < 1024) {
    return `${Math.round(value)} ${SPEED_UNITS[0]}`;
  }
  let scaled = value;
  let unitIndex = 0;
  while (scaled >= 1024 && unitIndex < SPEED_UNITS.length - 1) {
    scaled /= 1024;
    unitIndex += 1;
  }
  return `${scaled.toFixed(1)} ${SPEED_UNITS[unitIndex]}`;
};

/** 计算活动任务整体进度（0~1） */
export const computeOverallProgress = (tasks: IndicatorTask[]): number => {
  const active = tasks.filter(
    (task) => task.status === 'active' && task.totalLength > 0,
  );
  if (active.length === 0) {
    return 0;
  }
  const total = active.reduce((sum, task) => sum + task.totalLength, 0);
  const completed = active.reduce(
    (sum, task) => sum + Math.min(task.completedLength, task.totalLength),
    0,
  );
  if (total <= 0) {
    return 0;
  }
  return Math.min(1, Math.max(0, completed / total));
};

/** 同步托盘速度与任务栏进度 */
export const syncAppIndicators = (input: AppIndicatorInput) => {
  const settings = getAppSettingsSnapshot();
  const speedText = settings.traySpeedometer
    ? `↓${formatSpeed(input.downloadSpeed)} ↑${formatSpeed(input.uploadSpeed)}`
    : '';
  setTraySpeedText(speedText);

  const mainWindow = WindowClass.getMainWindow();
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }
  if (!settings.showProgressBar) {
    mainWindow.setProgressBar(0);
    return;
  }
  mainWindow.setProgressBar(computeOverallProgress(input.tasks));
};

/** 清理托盘速度与任务栏进度 */
export const clearAppIndicators = () => {
  setTraySpeedText('');
  const mainWindow = WindowClass.getMainWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setProgressBar(0);
  }
};
