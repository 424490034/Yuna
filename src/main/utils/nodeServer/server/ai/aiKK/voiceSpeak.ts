import { LogicFuncProps } from '../../../router';
import VoiceService from './services/voiceService';
import type { VoiceSpeakRequest, VoiceSpeakResponse } from '../../../types/ai/aikkVoiceTypes';

/** 语音播报请求类型 */
type VoiceSpeakProps = LogicFuncProps<VoiceSpeakResponse, VoiceSpeakRequest>;

/** 精灵球语音播报，通过 VoiceService 调度器进行智能播报 */
export default async function (
  requestData: VoiceSpeakProps
): Promise<VoiceSpeakResponse> {
  const {
    requestBody: { body },
  } = requestData;

  /** 获取 VoiceService 单例并调用智能播报 */
  const service = VoiceService.getInstance();
  return service.speak(body.text, {
    emotion: body.emotion,
    priority: body.priority,
  });
}
