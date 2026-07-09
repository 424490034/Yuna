import MiniMaxTTS from './minimaxTts';
import EdgeTTS from './edgeTts';
import { VoiceConfigStore } from './voiceConfigStore';
import type { AIKKVoiceConfig } from '../../../../types/ai/aikkVoiceTypes';

/** TTS 合成选项 */
interface SynthesizeOptions {
  /** 情绪 */
  emotion?: string;
  /** 输出文件路径 */
  outputFile?: string;
}

/** TTS 引擎工厂（单例），统一管理引擎实例化和降级策略 */
class TTSEngineFactory {
  /** 单例实例 */
  private static instance: TTSEngineFactory;
  /** MiniMax TTS 实例缓存 */
  private minimaxInstance: MiniMaxTTS | null = null;
  /** 上次 MiniMax 初始化时的 API Key */
  private lastMinimaxApiKey = '';

  /** 私有构造函数 */
  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): TTSEngineFactory {
    if (!TTSEngineFactory.instance) {
      TTSEngineFactory.instance = new TTSEngineFactory();
    }
    return TTSEngineFactory.instance;
  }

  /** 获取当前语音配置 */
  private getConfig(): AIKKVoiceConfig {
    return VoiceConfigStore.getInstance().getConfig();
  }

  /** 获取 MiniMax TTS 实例（带缓存，API Key 变化时重新创建） */
  getMiniMaxEngine(): MiniMaxTTS | null {
    const config = this.getConfig();
    if (!config.minimax.apiKey) {
      return null;
    }

    /* API Key 变化时重新创建实例 */
    if (this.minimaxInstance && this.lastMinimaxApiKey === config.minimax.apiKey) {
      return this.minimaxInstance;
    }

    this.minimaxInstance = new MiniMaxTTS(config.minimax);
    this.lastMinimaxApiKey = config.minimax.apiKey;
    return this.minimaxInstance;
  }

  /** 获取 Edge TTS 实例（每次创建新实例，因为配置可能变化） */
  getEdgeEngine(): EdgeTTS {
    const config = this.getConfig();
    return new EdgeTTS(config.edge);
  }

  /** 统一合成方法，自动选择引擎并处理降级 */
  async synthesize(
    text: string,
    options?: SynthesizeOptions,
  ): Promise<string> {
    const config = this.getConfig();
    const engine = config.engine;

    /* 优先使用指定引擎 */
    if (engine === 'minimax') {
      const minimax = this.getMiniMaxEngine();
      if (minimax) {
        try {
          return await minimax.synthesize(text, {
            emotion: options?.emotion,
            outputFile: options?.outputFile,
          });
        } catch {
          /* MiniMax 失败，降级到 Edge TTS */
        }
      }
    }

    /* Edge TTS 作为默认和降级引擎 */
    const edge = this.getEdgeEngine();
    return edge.synthesize(text, { outputFile: options?.outputFile });
  }

  /** 清除 MiniMax 实例缓存（配置变更时调用） */
  clearCache(): void {
    this.minimaxInstance = null;
    this.lastMinimaxApiKey = '';
  }
}

export default TTSEngineFactory;
