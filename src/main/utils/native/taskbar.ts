import { screen } from 'electron';
import { getNative } from '../desktopWindow';

// info 任务栏矩形区域类型
export type TaskbarRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

// info 任务栏信息类型
export type TaskbarInfo = {
  autoHide: boolean;
  isVisible: boolean;
  edge: 'top' | 'bottom' | 'left' | 'right';
  heightPx: number;
  rect: TaskbarRect;
};

// info 设置任务栏自动隐藏结果类型
export type TaskbarAutoHideResult = {
  ok: boolean;
  appliedBy: 'broadcast' | 'none';
  needExplorerRestart: boolean;
};

// info 任务栏边界选项类型
type TaskbarBoundsOptions = {
  boundsX: number;
  boundsY: number;
  boundsW: number;
  boundsH: number;
};

// info 原生模块类型
type TaskbarNativeModule = {
  taskbarInfo?: (o?: TaskbarBoundsOptions) => TaskbarInfo;
  taskbarSetAutoHide?: (e: boolean) => TaskbarAutoHideResult;
};

// info 获取任务栏原生模块(含存在性校验)
function getTaskbarNative(): TaskbarNativeModule | null {
  try {
    const m = getNative() as unknown as TaskbarNativeModule;
    if (
      m &&
      (typeof m.taskbarInfo === 'function' ||
        typeof m.taskbarSetAutoHide === 'function')
    ) {
      return m as unknown as NonNullable<TaskbarNativeModule>;
    }
  } catch {
    void 0;
  }
  return null;
}

// info 任务栏信息默认值
const DEFAULT_TASKBAR_INFO: TaskbarInfo = {
  autoHide: false,
  isVisible: true,
  edge: 'bottom',
  heightPx: 40,
  rect: { left: 0, top: 0, right: 0, bottom: 0 },
};

// info 获取任务栏信息
export function getTaskbarInfo(displayId?: number): TaskbarInfo {
  const native = getTaskbarNative();
  if (!native || typeof native.taskbarInfo !== 'function') {
    return DEFAULT_TASKBAR_INFO;
  }
  try {
    const displays = screen.getAllDisplays();
    const chosen =
      typeof displayId === 'number'
        ? displays.find((d) => d.id === displayId) || screen.getPrimaryDisplay()
        : screen.getPrimaryDisplay();
    const opts: TaskbarBoundsOptions = {
      boundsX: chosen.bounds.x,
      boundsY: chosen.bounds.y,
      boundsW: chosen.bounds.width,
      boundsH: chosen.bounds.height,
    };
    return native.taskbarInfo(opts);
  } catch {
    return DEFAULT_TASKBAR_INFO;
  }
}

// info 设置任务栏自动隐藏
export function setTaskbarAutoHide(enable: boolean): TaskbarAutoHideResult {
  const native = getTaskbarNative();
  if (!native || typeof native.taskbarSetAutoHide !== 'function') {
    return { ok: false, appliedBy: 'none', needExplorerRestart: false };
  }
  try {
    return native.taskbarSetAutoHide(enable);
  } catch {
    return { ok: false, appliedBy: 'none', needExplorerRestart: false };
  }
}
