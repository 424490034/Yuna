import Store from 'electron-store';
import type { AIKKVoiceConfig } from '../../../../types/ai/aikkVoiceTypes';
import { DEFAULT_AIKK_VOICE_CONFIG } from '../../../../types/ai/aikkVoiceTypes';

/** 语音配置存储结构 */
interface AIKKVoiceStoreSchema {
  config: AIKKVoiceConfig;
}

/** 语音配置存储服务（单例） */
export class VoiceConfigStore {
  /** 单例实例 */
  private static instance: VoiceConfigStore;
  /** electron-store 实例 */
  private store: Store<AIKKVoiceStoreSchema>;

  private constructor() {
    this.store = new Store<AIKKVoiceStoreSchema>({
      name: 'aikk-voice-config',
      defaults: {
        config: DEFAULT_AIKK_VOICE_CONFIG,
      },
    });
  }

  /** 获取单例实例 */
  static getInstance(): VoiceConfigStore {
    if (!VoiceConfigStore.instance) {
      VoiceConfigStore.instance = new VoiceConfigStore();
    }
    return VoiceConfigStore.instance;
  }

  /** 获取语音配置 */
  getConfig(): AIKKVoiceConfig {
    return this.store.get('config', DEFAULT_AIKK_VOICE_CONFIG);
  }

  /** 设置语音配置（局部更新） */
  setConfig(config: Partial<AIKKVoiceConfig>): AIKKVoiceConfig {
    const currentConfig = this.getConfig();
    const newConfig = { ...currentConfig, ...config };
    this.store.set('config', newConfig);
    return newConfig;
  }

  /** 重置语音配置为默认值 */
  resetConfig(): AIKKVoiceConfig {
    this.store.set('config', DEFAULT_AIKK_VOICE_CONFIG);
    return DEFAULT_AIKK_VOICE_CONFIG;
  }
}
