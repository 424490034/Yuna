import { LogicFuncProps } from '../../../router';
import type { AIKKVoiceConfig } from '../../../types/ai/aikkVoiceTypes';
import TTSEngineFactory from './services/ttsEngineFactory';
import { VoiceConfigStore } from './services/voiceConfigStore';

/** 语音配置设置请求类型 */
export type VoiceConfigSetRequest = Partial<AIKKVoiceConfig>;

type VoiceConfigSetProps = LogicFuncProps<AIKKVoiceConfig, VoiceConfigSetRequest>;

/** 设置语音配置 */
export default async function (
  requestData: VoiceConfigSetProps
): Promise<AIKKVoiceConfig> {
  const {
    requestBody: { body },
  } = requestData;

  /** 获取语音配置存储单例 */
  const store = VoiceConfigStore.getInstance();
  /** 局部更新配置 */
  const config = store.setConfig(body);
  /** 清理 TTS 引擎缓存 */
  TTSEngineFactory.getInstance().clearCache();
  return config;
}
