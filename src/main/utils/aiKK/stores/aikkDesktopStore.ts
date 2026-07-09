import Store from 'electron-store';
import type { AIKKDesktopWindowConfig } from '../types/desktop';

interface AIKKDesktopStoreSchema {
  /** 桌面窗口配置 */
  config: AIKKDesktopWindowConfig;
}

const DEFAULT_DESKTOP_CONFIG: AIKKDesktopWindowConfig = {
  isEnabled: false,
  isVisible: false,
  bounds: {
    x: 80,
    y: 80,
    width: 360,
    height: 420,
  },
  alwaysOnTop: true,
  lyricMode: 'inline',
};

export class AIKKDesktopStore {
  /** 单例实例 */
  private static instance: AIKKDesktopStore;
  /** electron-store 实例 */
  private store: Store<AIKKDesktopStoreSchema>;

  private constructor() {
    this.store = new Store<AIKKDesktopStoreSchema>({
      name: 'aikk-desktop-window',
      defaults: {
        config: DEFAULT_DESKTOP_CONFIG,
      },
    });
  }

  /** 获取单例实例 */
  static getInstance(): AIKKDesktopStore {
    if (!AIKKDesktopStore.instance) {
      AIKKDesktopStore.instance = new AIKKDesktopStore();
    }
    return AIKKDesktopStore.instance;
  }

  /** 获取桌面窗口配置 */
  getConfig(): AIKKDesktopWindowConfig {
    return this.store.get('config', DEFAULT_DESKTOP_CONFIG);
  }

  /** 保存桌面窗口配置 */
  setConfig(config: AIKKDesktopWindowConfig): AIKKDesktopWindowConfig {
    this.store.set('config', config);
    return config;
  }

  /** 合并桌面窗口配置 */
  patchConfig(
    config: Partial<AIKKDesktopWindowConfig>,
  ): AIKKDesktopWindowConfig {
    const nextConfig: AIKKDesktopWindowConfig = {
      ...this.getConfig(),
      ...config,
      updateTime: Date.now(),
    };
    this.store.set('config', nextConfig);
    return nextConfig;
  }
}
