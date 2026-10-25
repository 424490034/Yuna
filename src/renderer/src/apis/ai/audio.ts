import {
  AIAudioSTTRequest,
  AIAudioSTTResponse,
} from '../../../../main/utils/nodeServer/server/ai/audio/stt';
import {
  AIAudioTTSResponse,
  AIAudioTTSRequest,
} from '../../../../main/utils/nodeServer/server/ai/audio/tts';
import type {
  SttEndpointRequest,
  SttEndpointResponse,
} from '../../../../main/utils/nodeServer/server/ai/audio/sttEndpoint';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info STT 端点检测会话（逐帧能量 → 语音段边界）
export const useAIAudioSTTEndpoint = () =>
  useRequest<SttEndpointResponse, SttEndpointRequest>(
    {
      url: NodeIPCServerUrl.AIAudioSTTEndpoint,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info AI 语音转写
export const useAIAudioToSTT = () =>
  useRequest<AIAudioSTTResponse, AIAudioSTTRequest>(
    {
      url: NodeIPCServerUrl.AIAudioSTT,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info AI 文本转语音
export const useAIAudioToTTS = () =>
  useRequest<AIAudioTTSResponse, AIAudioTTSRequest>(
    {
      url: NodeIPCServerUrl.AIAudioTTS,
      method: 'post',
    },
    {
      manual: true,
    },
  );
