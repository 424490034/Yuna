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
  /** 播放音量（0-100；缺省按引擎默认） */
  volume?: number;
  /** 引擎失败时是否允许系统语音回退（默认 true） */
  allowSystemFallback?: boolean;
  /** 是否等待播放完成并返回失败 */
  awaitCompletion?: boolean;
}

/** 调用 ide 内核系统 TTS 朗读（消费方，失败静默降级） */
export const useIdeVoiceSpeak = () =>
  useRequest<IdeVoiceSpeakResult, IdeVoiceSpeakBody>(
    {
      url: NodeIPCServerUrl.IdeVoiceSpeak,
      method: 'post',
    },
    {
      // info 手动触发，避免挂载时发送空文本请求
      manual: true,
      // info 桌宠事件可能连续触发；不取消在途请求，避免误判播放成败
      autoCancel: false,
    },
  );
