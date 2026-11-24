import { BrowserWindow } from 'electron';
import { WallpaperWindows } from '../../desktopWindow';
import { resolveBroadcastThrottle } from '../../windowBroadcast/throttlePolicies';
import {
  windowBroadcastCenter,
  type BroadcastTarget,
} from '../../windowBroadcast/windowBroadcastCenter';
import mainWindowHolder from '../mainWindow';

/** 把窗口收敛为广播目标；无 webContents 的窗口跳过 */
const toBroadcastTarget = (win: BrowserWindow): BroadcastTarget | null => {
  // info 无 webContents（测试桩/异常窗口）不参与广播
  const contents = win.webContents;
  if (!contents) {
    return null;
  }
  return {
    // info 全局窗口以 webContents id 作为窗口身份
    winId: String(contents.id),
    // info 销毁判定沿用 Electron 语义
    isAlive: () => !win.isDestroyed(),
    // info 原样转发全部参数，保持既有 send 语义
    send: (channel, args) => contents.send(channel, ...args),
  };
};

// info 向所有窗口广播 IPC 事件，包括主窗口和所有壁纸窗口
// info 进度/增量通道经共享广播层按 100-250ms 尾部节流合并，终态立即发送
export const broadcastToAllWindows = (
  mainWindow: BrowserWindow | null,
  channel: string,
  ...args: unknown[]
) => {
  // info 解析实际主窗口
  const resolvedMainWindow = mainWindow ?? mainWindowHolder.getMainWindow();
  // info 候选窗口：主窗口在前，壁纸窗口随后
  const targets: BroadcastTarget[] = [];
  if (resolvedMainWindow) {
    const target = toBroadcastTarget(resolvedMainWindow);
    if (target) {
      targets.push(target);
    }
  }
  // info 追加全部壁纸窗口
  WallpaperWindows.forEach((win) => {
    if (!win || win.isDestroyed()) {
      return;
    }
    const target = toBroadcastTarget(win);
    if (target) {
      targets.push(target);
    }
  });
  // info 解析该通道的进度节流计划（未注册通道返回 null，保持立即发送）
  const throttlePlan = resolveBroadcastThrottle('global', channel, args);
  // info 统一经广播中心投递：显式取消订阅的主题按订阅裁剪，其余保持全量语义
  windowBroadcastCenter.broadcast({
    channel,
    args,
    scope: 'global',
    targets,
    topic: channel,
    throttleMs: throttlePlan?.intervalMs,
    throttleKey: throttlePlan?.key,
    immediate: throttlePlan?.immediate === true,
  });
};

/** 立即冲刷共享广播层积压的进度补丁（进程退出/测试收尾） */
export const flushBroadcastToAllWindows = (): void => {
  windowBroadcastCenter.flushThrottle();
};
