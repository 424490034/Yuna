import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

/** ide 语音朗读响应 */
export interface IdeVoiceSpeakResult {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** ide 语音朗读请求 */
export interface IdeVoiceSpeakBody {
  /** 待朗读文本 */
  text?: string;
}

/** 调用 ide 内核系统 TTS 朗读（消费方，失败静默降级） */
export const useIdeVoiceSpeak = () =>
  useRequest<IdeVoiceSpeakResult, IdeVoiceSpeakBody>({
    url: NodeIPCServerUrl.IdeVoiceSpeak,
    method: 'post',
  });
