import type { BrowserWindow } from 'electron';
import {
  closeKKDesktopWin,
  getKKDesktopWin,
  hideKKDesktopWin,
  openKKDesktopWin,
  setKKDesktopWinBounds,
  showKKDesktopWin,
} from '../../routerWin/kkDesktop/win';
import { AIKKDesktopStore } from '../stores/aikkDesktopStore';
import type { AIKKRuntimeEventLevel } from '../stores/aikkRuntimeStore';
import { AIKKRuntimeStore } from '../stores/aikkRuntimeStore';
import type {
  AIKKDesktopBounds,
  AIKKDesktopStatus,
  AIKKDesktopWindowConfig,
} from '../types/desktop';
import { AIKKEventBroadcastService } from './AIKKEventBroadcastService';

const MIN_DESKTOP_WIDTH = 240;
const MAX_DESKTOP_WIDTH = 520;
const MIN_DESKTOP_HEIGHT = 140;
const MAX_DESKTOP_HEIGHT = 520;

export class AIKKDesktopWindowService {
  /** 单例实例 */
  private static instance: AIKKDesktopWindowService;
  /** 桌面窗口存储 */
  private readonly desktopStore = AIKKDesktopStore.getInstance();
  /** 运行态存储 */
  private readonly runtimeStore = AIKKRuntimeStore.getInstance();

  private constructor() {
    AIKKEventBroadcastService.getInstance().registerDesktopWindowGetter(() => this.getWindow());
  }

  /** 获取单例实例 */
  static getInstance(): AIKKDesktopWindowService {
    if (!AIKKDesktopWindowService.instance) {
      AIKKDesktopWindowService.instance = new AIKKDesktopWindowService();
    }
    return AIKKDesktopWindowService.instance;
  }

  /** 获取桌面窗口 */
  getWindow(): BrowserWindow | null {
    return getKKDesktopWin();
  }

  /** 获取桌面窗口状态 */
  getStatus(): AIKKDesktopStatus {
    return this.buildStatus(null);
  }

  /** 打开桌面窗口 */
  open(): AIKKDesktopStatus {
    try {
      const config = this.desktopStore.patchConfig({
        isEnabled: true,
        isVisible: true,
        createTime: this.desktopStore.getConfig().createTime ?? Date.now(),
      });
      const window = openKKDesktopWin(config.bounds);
      this.bindWindowLifecycle(window);
      this.addDesktopEvent('success', 'KK 桌面窗口已打开');
      return this.buildStatus(null);
    } catch (error) {
      return this.setError(error instanceof Error ? error.message : String(error));
    }
  }

  /** 显示桌面窗口 */
  show(): AIKKDesktopStatus {
    try {
      const config = this.desktopStore.patchConfig({
        isEnabled: true,
        isVisible: true,
      });
      const window = showKKDesktopWin(config.bounds);
      this.bindWindowLifecycle(window);
      this.addDesktopEvent('success', 'KK 桌面窗口已显示');
      return this.buildStatus(null);
    } catch (error) {
      return this.setError(error instanceof Error ? error.message : String(error));
    }
  }

  /** 隐藏桌面窗口 */
  hide(): AIKKDesktopStatus {
    try {
      hideKKDesktopWin();
      this.desktopStore.patchConfig({ isVisible: false });
      this.addDesktopEvent('info', 'KK 桌面窗口已隐藏');
      return this.buildStatus(null);
    } catch (error) {
      return this.setError(error instanceof Error ? error.message : String(error));
    }
  }

  /** 关闭桌面窗口 */
  close(): AIKKDesktopStatus {
    try {
      closeKKDesktopWin();
      this.desktopStore.patchConfig({
        isEnabled: false,
        isVisible: false,
      });
      this.addDesktopEvent('info', 'KK 桌面窗口已关闭');
      return this.buildStatus(null);
    } catch (error) {
      return this.setError(error instanceof Error ? error.message : String(error));
    }
  }

  /** 设置窗口边界 */
  setBounds(bounds: AIKKDesktopBounds): AIKKDesktopStatus {
    try {
      const nextBounds = this.normalizeBounds(bounds);
      this.desktopStore.patchConfig({ bounds: nextBounds });
      setKKDesktopWinBounds(nextBounds);
      this.addDesktopEvent('info', 'KK 桌面窗口位置已同步');
      return this.buildStatus(null);
    } catch (error) {
      return this.setError(error instanceof Error ? error.message : String(error));
    }
  }

  /** 记录桌面窗口错误 */
  setError(error: string): AIKKDesktopStatus {
    this.addDesktopEvent('error', error);
    return this.buildStatus(error);
  }

  /** 绑定窗口生命周期 */
  private bindWindowLifecycle(window: BrowserWindow): void {
    window.removeAllListeners('move');
    window.removeAllListeners('resize');
    window.on('move', () => this.syncWindowBounds(window));
    window.on('resize', () => this.syncWindowBounds(window));
    window.once('closed', () => {
      this.desktopStore.patchConfig({ isVisible: false });
    });
  }

  /** 同步窗口边界 */
  private syncWindowBounds(window: BrowserWindow): void {
    if (window.isDestroyed()) {
      return;
    }
    this.desktopStore.patchConfig({ bounds: window.getBounds() });
  }

  /** 追加桌面窗口事件 */
  private addDesktopEvent(level: AIKKRuntimeEventLevel, message: string): void {
    this.runtimeStore.addEvent({
      type: 'desktop',
      level,
      message,
    });
  }

  /** 构建桌面窗口状态 */
  private buildStatus(error: string | null): AIKKDesktopStatus {
    const window = this.getWindow();
    return {
      isCreated: Boolean(window),
      isVisible: Boolean(window?.isVisible()),
      isDestroyed: !window || window.isDestroyed(),
      isFocused: Boolean(window?.isFocused()),
      bounds: window && !window.isDestroyed() ? window.getBounds() : null,
      config: this.getSafeConfig(),
      error,
    };
  }

  /** 获取安全配置 */
  private getSafeConfig(): AIKKDesktopWindowConfig {
    const config = this.desktopStore.getConfig();
    return {
      ...config,
      bounds: this.normalizeBounds(config.bounds),
    };
  }

  /** 规范窗口边界 */
  private normalizeBounds(bounds: AIKKDesktopBounds): AIKKDesktopBounds {
    return {
      x: Number.isFinite(bounds.x) ? bounds.x : 80,
      y: Number.isFinite(bounds.y) ? bounds.y : 80,
      width: Math.min(Math.max(bounds.width, MIN_DESKTOP_WIDTH), MAX_DESKTOP_WIDTH),
      height: Math.min(Math.max(bounds.height, MIN_DESKTOP_HEIGHT), MAX_DESKTOP_HEIGHT),
    };
  }
}
