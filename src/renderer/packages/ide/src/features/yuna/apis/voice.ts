/** 语音接口（nodeServer POST 通道）：朗读 + 语音输入（端点检测 / 转写） */

import type {
  SttEndpointRequest,
  SttEndpointResponse,
} from '../../../../../../../main/utils/nodeServer/server/ai/audio/sttEndpoint';
import type { SttEndpointEvent } from '../../../../../../../main/utils/aiRuntime/ide/voice/sttRuntimeCore';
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

/** 转写请求体（audioBase64 不含 data: 前缀） */
export interface SttTranscribeBody {
  /** 音频 base64 数据 */
  audioBase64: string;
  /** 音频文件名（决定临时文件扩展名） */
  audioFileName: string;
  /** ISO-639-1 语言码；自动检测时不传 */
  language?: string;
}

/** 转写响应体 */
export interface SttTranscribeResponse {
  /** 转写文本 */
  text: string;
}

export type { SttEndpointEvent, SttEndpointRequest, SttEndpointResponse };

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

/** STT 端点检测会话（逐帧能量 → 语音段边界） */
export const useSttEndpoint = () =>
  useRequest<SttEndpointResponse, SttEndpointRequest>(
    {
      url: NodeIPCServerUrl.AIAudioSTTEndpoint,
      method: 'post',
    },
    { manual: true },
  );

/** 语音转写 */
export const useSttTranscribe = () =>
  useRequest<SttTranscribeResponse, SttTranscribeBody>(
    {
      url: NodeIPCServerUrl.AIAudioSTT,
      method: 'post',
    },
    { manual: true },
  );
