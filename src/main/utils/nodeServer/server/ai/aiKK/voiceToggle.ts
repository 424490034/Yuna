import { LogicFuncProps } from '../../../router';
import VoiceService from './services/voiceService';
import type { AIKKVoiceConfig, VoiceToggleRequest } from '../../../types/ai/aikkVoiceTypes';

/** 语音开关请求类型 */
type VoiceToggleProps = LogicFuncProps<AIKKVoiceConfig, VoiceToggleRequest>;

/** 切换精灵球语音开关，通过 VoiceService 调度器管理开关状态 */
export default async function (
  requestData: VoiceToggleProps
): Promise<AIKKVoiceConfig> {
  const {
    requestBody: { body },
  } = requestData;

  /** 获取 VoiceService 单例并切换语音开关 */
  const service = VoiceService.getInstance();
  return service.toggle(body.enabled);
}
