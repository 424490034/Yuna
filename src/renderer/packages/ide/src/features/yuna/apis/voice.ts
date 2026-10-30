/** 语音朗读接口（nodeServer POST 通道） */

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';

/** 朗读接口响应 */
export interface VoiceRpcResponse {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** 朗读请求体 */
export interface VoiceSpeakBody {
  /** 待朗读文本 */
  text: string;
}

/** 朗读文本（手动触发，不等待播放完成） */
export const useSpeakVoice = () =>
  useRequest<VoiceRpcResponse, VoiceSpeakBody>(
    {
      url: NodeIPCServerUrl.IdeVoiceSpeak,
      method: 'post',
    },
    { manual: true },
  );

/** 停止朗读并清空队列 */
export const useStopVoice = () =>
  useRequest<VoiceRpcResponse>(
    {
      url: NodeIPCServerUrl.IdeVoiceStop,
      method: 'post',
    },
    { manual: true },
  );
