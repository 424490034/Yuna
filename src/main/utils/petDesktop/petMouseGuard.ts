import { ipcMain, screen } from 'electron';
import { getKKDesktopWin } from '../routerWin/kkDesktop/win';
import { IpcMainKey } from '../../consts';
import { aiLogger } from '../logger';

/** 可交互矩形（窗口内坐标） */
export interface PetHitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 命中区负载（渲染层上报；窗口内坐标） */
interface PetHitAreaPayload {
  /** 交互矩形列表（空=全部穿透） */
  rects: PetHitRect[];
  /** 窗口内宽高（光标换算基准） */
  windowWidth: number;
  windowHeight: number;
}

/** 最新命中区负载 */
let latest: PetHitAreaPayload = { rects: [], windowWidth: 0, windowHeight: 0 };

/** 轮询定时器 */
let pollTimer: ReturnType<typeof setInterval> | null = null;

/** 当前穿透态（避免重复 setIgnoreMouseEvents） */
let currentIgnore = true;

/** 轮询周期（毫秒） */
const POLL_INTERVAL_MS = 30;

/** 命中矩形外扩缓冲（px；光标快速划入时提前解除穿透，消除点击竞态） */
const HIT_EXPAND_PX = 12;

/** 判定光标（屏幕坐标）是否命中任一交互矩形 */
const hitTest = (): boolean => {
  const win = getKKDesktopWin();
  if (!win) {
    return false;
  }
  if (latest.rects.length === 0) {
    return false;
  }
  const cursor = screen.getCursorScreenPoint();
  const bounds = win.getBounds();
  /** 光标窗口内坐标 */
  const localX = cursor.x - bounds.x;
  const localY = cursor.y - bounds.y;
  if (localX < 0 || localY < 0 || localX > bounds.width || localY > bounds.height) {
    return false;
  }
  // info DPI 修正：渲染层上报的是 CSS 像素（DIP），getBounds 同为 DIP，无需换算
  return latest.rects.some(
    (r) =>
      localX >= r.x - HIT_EXPAND_PX &&
      localX <= r.x + r.width + HIT_EXPAND_PX &&
      localY >= r.y - HIT_EXPAND_PX &&
      localY <= r.y + r.height + HIT_EXPAND_PX,
  );
};

/** 轮询一次：按命中态切换穿透 */
const pollOnce = (): void => {
  const win = getKKDesktopWin();
  if (!win) {
    return;
  }
  const shouldIgnore = !hitTest();
  if (shouldIgnore === currentIgnore) {
    return;
  }
  currentIgnore = shouldIgnore;
  win.setIgnoreMouseEvents(shouldIgnore);
  aiLogger.info(`[petMouseGuard] 穿透切换: ignore=${shouldIgnore}`);
};

/** 启动鼠标穿透守卫（幂等） */
export function initPetMouseGuard(): void {
  if (pollTimer) {
    return;
  }
  ipcMain.removeAllListeners(IpcMainKey.PetHitArea);
  ipcMain.on(IpcMainKey.PetHitArea, (_event, payloadArg: PetHitAreaPayload | PetHitAreaPayload[]) => {
    /** 渲染层经 preload sendMessage 传数组参数，取首元素 */
    const payload = Array.isArray(payloadArg) ? payloadArg[0] : payloadArg;
    latest = {
      rects: Array.isArray(payload?.rects) ? payload.rects : [],
      windowWidth: Number(payload?.windowWidth) || 0,
      windowHeight: Number(payload?.windowHeight) || 0,
    };
  });
  pollTimer = setInterval(pollOnce, POLL_INTERVAL_MS);
  aiLogger.info(`[petMouseGuard] 已启动（${POLL_INTERVAL_MS}ms 光标轮询）`);
}

/** 停止守卫（应用退出用） */
export function destroyPetMouseGuard(): void {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}
