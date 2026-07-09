import type { BrowserWindow } from 'electron';
import mainWindowHolder from '../../nodeServer/mainWindow';
import type { AIKKEventChannel, AIKKEventPayload } from '../types/events';

export class AIKKEventBroadcastService {
  /** 单例实例 */
  private static instance: AIKKEventBroadcastService;
  /** KK 桌面窗口获取器 */
  private desktopWindowGetter: (() => BrowserWindow | null) | null = null;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKEventBroadcastService {
    if (!AIKKEventBroadcastService.instance) {
      AIKKEventBroadcastService.instance = new AIKKEventBroadcastService();
    }
    return AIKKEventBroadcastService.instance;
  }

  /** 注册 KK 桌面窗口获取器 */
  registerDesktopWindowGetter(getter: () => BrowserWindow | null): void {
    this.desktopWindowGetter = getter;
  }

  /** 广播 aiKK 事件 */
  broadcast(channel: AIKKEventChannel, payload: AIKKEventPayload): void {
    const windows = this.getTargetWindows();
    windows.forEach((window) => {
      window.webContents.send(channel, payload);
    });
  }

  /** 获取目标窗口列表 */
  private getTargetWindows(): BrowserWindow[] {
    const windows: BrowserWindow[] = [];
    const mainWindow = mainWindowHolder.getMainWindow();
    if (mainWindow && !mainWindow.isDestroyed()) {
      windows.push(mainWindow);
    }
    const desktopWindow = this.desktopWindowGetter?.() ?? null;
    if (desktopWindow && !desktopWindow.isDestroyed() && desktopWindow !== mainWindow) {
      windows.push(desktopWindow);
    }
    return windows;
  }
}
