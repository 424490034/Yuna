import {
  AIAudioSTTRequest,
  AIAudioSTTResponse,
} from '../../../../main/utils/nodeServer/server/ai/audio/stt';
import {
  AIAudioTTSResponse,
  AIAudioTTSRequest,
} from '../../../../main/utils/nodeServer/server/ai/audio/tts';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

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
