import { LogicFuncProps } from '../../../router';
import VoiceService from './services/voiceService';
import type { AIKKVoiceConfig, VoiceEngineSetRequest } from '../../../types/ai/aikkVoiceTypes';

/** 引擎切换请求类型 */
type VoiceEngineSetProps = LogicFuncProps<AIKKVoiceConfig, VoiceEngineSetRequest>;

/** 切换精灵球 TTS 引擎，通过 VoiceService 调度器管理引擎切换 */
export default async function (
  requestData: VoiceEngineSetProps
): Promise<AIKKVoiceConfig> {
  const {
    requestBody: { body },
  } = requestData;

  /** 获取 VoiceService 单例并切换 TTS 引擎 */
  const service = VoiceService.getInstance();
  return service.setEngine(body.engine);
}
