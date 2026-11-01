/**
 * mouseGuard — 桌宠窗口鼠标穿透守卫
 *
 * forward 模式在部分环境不转发 mousemove，改为标准轮询方案：
 * 主进程 100ms 轮询光标屏幕坐标，与页面上报的可交互矩形（页面坐标）求交，
 * 命中即退出穿透（可交互），未命中恢复穿透。拖拽期间强制可交互。
 */
import { ipcMain, screen } from 'electron';
import { IpcMainKey } from '../../consts';
import { aiLogger } from '../logger';
import { getKKDesktopWin } from '../routerWin/kkDesktop/win';

/** 轮询间隔（毫秒） */
const POLL_INTERVAL_MS = 100;

/** 可交互矩形（页面坐标） */
export interface PetHitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 页面上报负载 */
interface PetHitAreaPayload {
  /** 可交互矩形列表 */
  rects: PetHitRect[];
  /** 是否拖拽中（拖拽期间强制可交互） */
  dragging: boolean;
}

/** 最新上报缓存 */
let latest: PetHitAreaPayload = { rects: [], dragging: false };

/** 轮询定时器 */
let pollTimer: ReturnType<typeof setInterval> | null = null;

/** 当前穿透态（去重） */
let ignoreState: boolean | null = null;

/** 判定光标是否落在任一矩形内（页面坐标系） */
const hitTest = (pageX: number, pageY: number): boolean => {
  for (const r of latest.rects) {
    if (
      pageX >= r.x &&
      pageX <= r.x + r.width &&
      pageY >= r.y &&
      pageY <= r.y + r.height
    ) {
      return true;
    }
  }
  return false;
};

/** 轮询一次：光标 → 页面坐标 → 命中 → 切换穿透 */
const pollOnce = (): void => {
  const win = getKKDesktopWin();
  if (!win) {
    return;
  }
  // info 拖拽期间强制可交互（宠物跟随光标，bbox 可能短暂滞后）
  let shouldIgnore: boolean;
  if (latest.dragging) {
    shouldIgnore = false;
  } else {
    const contentBounds = win.getContentBounds();
    const cursor = screen.getCursorScreenPoint();
    const pageX = cursor.x - contentBounds.x;
    const pageY = cursor.y - contentBounds.y;
    shouldIgnore = !hitTest(pageX, pageY);
  }
  if (ignoreState === shouldIgnore) {
    return;
  }
  ignoreState = shouldIgnore;
  win.setIgnoreMouseEvents(shouldIgnore);
  aiLogger.info(`[petMouseGuard] 穿透切换: ignore=${shouldIgnore}`);
};

/** 初始化守卫（幂等）：注册上报通道并启动轮询 */
export function initPetMouseGuard(): void {
  if (pollTimer) {
    return;
  }
  ipcMain.on(IpcMainKey.PetHitArea, (_event, payload: PetHitAreaPayload) => {
    if (
      payload &&
      Array.isArray(payload.rects) &&
      payload.rects.every(
        (r) =>
          typeof r?.x === 'number' &&
          typeof r?.y === 'number' &&
          typeof r?.width === 'number' &&
          typeof r?.height === 'number',
      )
    ) {
      latest = { rects: payload.rects, dragging: payload.dragging === true };
    }
  });
  pollTimer = setInterval(pollOnce, POLL_INTERVAL_MS);
  aiLogger.info('[petMouseGuard] 已启动（100ms 光标轮询）');
}

/** 停止守卫（窗口关闭后由调用方触发） */
export function destroyPetMouseGuard(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  latest = { rects: [], dragging: false };
  ignoreState = null;
}
