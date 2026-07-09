import EdgeTTS from '../../nodeServer/server/ai/aiKK/services/edgeTts';
import MiniMaxTTS from '../../nodeServer/server/ai/aiKK/services/minimaxTts';
import VoiceCacheService from '../../nodeServer/server/ai/aiKK/services/voiceCacheService';
import TTSEngineFactory from '../../nodeServer/server/ai/aiKK/services/ttsEngineFactory';
import VoiceService from '../../nodeServer/server/ai/aiKK/services/voiceService';
import { VoiceConfigStore } from '../../nodeServer/server/ai/aiKK/services/voiceConfigStore';
import {
  KK_VOICE_PHRASES,
} from '../../nodeServer/types/ai/aikkVoiceTypes';
import type {
  AIKKVoiceConfig,
  TTSCheckResult,
  TTSEngineType,
  VoiceCacheClearResponse,
  VoiceCacheGenerateResponse,
  VoiceCacheListResponse,
  VoiceCachePhrase,
  VoiceSpeakRequest,
  VoiceSpeakResponse,
} from '../../nodeServer/types/ai/aikkVoiceTypes';

/** 计算推荐 TTS 引擎 */
const determineRecommended = (
  pythonAvailable: boolean,
  edgeAvailable: boolean,
  minimaxAvailable: boolean,
): { recommended: TTSEngineType | 'none'; recommendedReason: string } => {
  if (minimaxAvailable) {
    return {
      recommended: 'minimax',
      recommendedReason: 'MiniMax API 可用，推荐使用（音质更好、无需本地依赖）',
    };
  }
  if (pythonAvailable && edgeAvailable) {
    return {
      recommended: 'edge',
      recommendedReason: 'Edge TTS 可用（免费，需 Python + edge-tts 模块）',
    };
  }
  if (pythonAvailable) {
    return {
      recommended: 'edge',
      recommendedReason: 'Python 环境可用，但 edge-tts 模块未安装，请执行 pip install edge-tts',
    };
  }
  return {
    recommended: 'none',
    recommendedReason: '无可用的 TTS 引擎，请安装 Python 环境或配置 MiniMax API Key',
  };
};

export class AIKKVoiceFacade {
  /** 单例实例 */
  private static instance: AIKKVoiceFacade;

  private constructor() {}

  /** 获取单例实例 */
  static getInstance(): AIKKVoiceFacade {
    if (!AIKKVoiceFacade.instance) {
      AIKKVoiceFacade.instance = new AIKKVoiceFacade();
    }
    return AIKKVoiceFacade.instance;
  }

  /** 获取语音配置 */
  getConfig(): AIKKVoiceConfig {
    return VoiceConfigStore.getInstance().getConfig();
  }

  /** 设置语音配置 */
  setConfig(config: Partial<AIKKVoiceConfig>): AIKKVoiceConfig {
    const nextConfig = VoiceConfigStore.getInstance().setConfig(config);
    TTSEngineFactory.getInstance().clearCache();
    return nextConfig;
  }

  /** 执行语音播报 */
  async speak(request: VoiceSpeakRequest): Promise<VoiceSpeakResponse> {
    return VoiceService.getInstance().speak(request.text, {
      emotion: request.emotion,
      priority: request.priority,
    });
  }

  /** 切换语音开关 */
  toggle(enabled: boolean): AIKKVoiceConfig {
    return VoiceService.getInstance().toggle(enabled);
  }

  /** 切换 TTS 引擎 */
  setEngine(engine: TTSEngineType): AIKKVoiceConfig {
    return VoiceService.getInstance().setEngine(engine);
  }

  /** 检查 TTS 依赖 */
  async check(): Promise<TTSCheckResult> {
    const config = VoiceConfigStore.getInstance().getConfig();
    const [python, edgeTTS] = await Promise.all([
      EdgeTTS.checkPython(),
      EdgeTTS.checkAvailable(),
    ]);
    const minimax = await new MiniMaxTTS(config.minimax).checkConnection();
    const recommended = determineRecommended(
      python.available,
      edgeTTS.available,
      minimax.available,
    );
    return {
      python,
      edgeTTS,
      minimax,
      ...recommended,
    };
  }

  /** 生成语音缓存 */
  async generateCache(force = false): Promise<VoiceCacheGenerateResponse> {
    return VoiceCacheService.getInstance().generateCache(force);
  }

  /** 获取语音缓存列表 */
  listCache(): VoiceCacheListResponse {
    return VoiceCacheService.getInstance().getCacheList();
  }

  /** 清理语音缓存 */
  clearCache(): VoiceCacheClearResponse {
    return VoiceCacheService.getInstance().clearCache();
  }

  /** 获取语音缓存短语 */
  getPhrases(): VoiceCachePhrase[] {
    return KK_VOICE_PHRASES;
  }

  /** 停止语音播报 */
  stop(): void {
    VoiceService.getInstance().stop();
  }
}
