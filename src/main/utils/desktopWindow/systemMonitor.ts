import { getNative } from './native';
import type { WebNative } from './native';
import type {
  NotificationState,
  PowerStatus,
  DisplayCoverageResult,
  TaskbarAccentState,
} from '../../types/native';

// info 检测是否有全屏应用运行
export function isFullScreenApp(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.isFullScreenApp === 'function') {
    return web.isFullScreenApp();
  }
  return false;
}

// info 获取用户通知状态
export function getNotificationState(): NotificationState | null {
  const web = getNative() as WebNative;
  if (typeof web.getNotificationState === 'function') {
    return web.getNotificationState();
  }
  return null;
}

// info 检测系统是否锁屏
export function isSessionLocked(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.isSessionLocked === 'function') {
    return web.isSessionLocked();
  }
  return false;
}

// info 获取指定进程音量
export function getAppVolume(pid: number): number {
  const web = getNative() as WebNative;
  if (typeof web.getAppVolume === 'function') {
    return web.getAppVolume(pid);
  }
  return -1;
}

// info 设置指定进程音量
export function setAppVolume(pid: number, level: number): boolean {
  const web = getNative() as WebNative;
  if (typeof web.setAppVolume === 'function') {
    return web.setAppVolume(pid, level);
  }
  return false;
}

// info 获取指定进程静音状态
export function getAppMute(pid: number): boolean {
  const web = getNative() as WebNative;
  if (typeof web.getAppMute === 'function') {
    return web.getAppMute(pid);
  }
  return false;
}

// info 设置指定进程静音状态
export function setAppMute(pid: number, mute: boolean): boolean {
  const web = getNative() as WebNative;
  if (typeof web.setAppMute === 'function') {
    return web.setAppMute(pid, mute);
  }
  return false;
}

// info 设置任务栏强调样式
export function setTaskbarAccent(
  state: TaskbarAccentState,
  color: number,
): boolean {
  const web = getNative() as WebNative;
  if (typeof web.setTaskbarAccent === 'function') {
    return web.setTaskbarAccent(state, color);
  }
  return false;
}

// info 重置任务栏默认样式
export function resetTaskbarAccent(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.resetTaskbarAccent === 'function') {
    return web.resetTaskbarAccent();
  }
  return false;
}

// info 获取系统电源状态
export function getPowerStatus(): PowerStatus | null {
  const web = getNative() as WebNative;
  if (typeof web.getPowerStatus === 'function') {
    return web.getPowerStatus();
  }
  return null;
}

// info 检测是否处于节电模式
export function isBatterySaver(): boolean {
  const web = getNative() as WebNative;
  if (typeof web.isBatterySaver === 'function') {
    return web.isBatterySaver();
  }
  return false;
}

// info 获取用户空闲时间（秒）
export function getIdleTime(): number {
  const web = getNative() as WebNative;
  if (typeof web.getIdleTime === 'function') {
    return web.getIdleTime();
  }
  return 0;
}

// info 检测用户是否空闲
export function isUserIdle(thresholdSeconds?: number): boolean {
  const web = getNative() as WebNative;
  if (typeof web.isUserIdle === 'function') {
    return web.isUserIdle(thresholdSeconds);
  }
  return false;
}

// info 增强版窗口覆盖检测
export function isDisplayCoveredEx(
  left: number,
  top: number,
  right: number,
  bottom: number,
  threshold?: number,
): DisplayCoverageResult | null {
  const web = getNative() as WebNative;
  if (typeof web.isDisplayCoveredEx === 'function') {
    return web.isDisplayCoveredEx(left, top, right, bottom, threshold);
  }
  return null;
}
