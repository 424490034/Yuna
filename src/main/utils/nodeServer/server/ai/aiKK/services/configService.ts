import Store from 'electron-store';
import type { AIKKConfig } from '../../../../types/ai/aikkTypes';
import { AI_KK_SKILLS_PATH } from '../../../../../../config/config';

/** 默认 aiKK 配置 */
const DEFAULT_CONFIG: AIKKConfig = {
  petName: '小助手',
  userName: '主人',
  personality: {
    preset: 'professional',
  },
  workspaceDir: AI_KK_SKILLS_PATH,
  agentId: '',
  setupComplete: false,
  wizardStep: 'profile',
};

/** aiKK 配置存储结构 */
interface AIKKStoreSchema {
  config: AIKKConfig;
}

/** aiKK 配置管理服务 */
export class ConfigService {
  private static instance: ConfigService;
  private store: Store<AIKKStoreSchema>;

  private constructor() {
    this.store = new Store<AIKKStoreSchema>({
      name: 'aikk-config',
      defaults: {
        config: DEFAULT_CONFIG,
      },
    });
  }

  /** 获取单例实例 */
  static getInstance(): ConfigService {
    if (!ConfigService.instance) {
      ConfigService.instance = new ConfigService();
    }
    return ConfigService.instance;
  }

  /** 获取配置 */
  getConfig(): AIKKConfig {
    return this.store.get('config', DEFAULT_CONFIG);
  }

  /** 设置配置 */
  setConfig(config: Partial<AIKKConfig>): AIKKConfig {
    const currentConfig = this.getConfig();
    const newConfig = { ...currentConfig, ...config };
    this.store.set('config', newConfig);
    return newConfig;
  }

  /** 重置配置 */
  resetConfig(): AIKKConfig {
    this.store.set('config', DEFAULT_CONFIG);
    return DEFAULT_CONFIG;
  }
}
