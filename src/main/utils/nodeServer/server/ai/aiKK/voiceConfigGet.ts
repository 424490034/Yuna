import { LogicFuncProps } from '../../../router';
import type { AIKKVoiceConfig } from '../../../types/ai/aikkVoiceTypes';
import { VoiceConfigStore } from './services/voiceConfigStore';

/** 获取语音配置请求类型 */
type VoiceConfigGetProps = LogicFuncProps<AIKKVoiceConfig, void>;

/** 获取语音配置 */
export default async function (
  _requestData: VoiceConfigGetProps
): Promise<AIKKVoiceConfig> {
  /** 获取语音配置存储单例 */
  const store = VoiceConfigStore.getInstance();
  return store.getConfig();
}
