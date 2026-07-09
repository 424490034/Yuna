import {
  OpenAIImageGenerateRequest,
  OpenAIImageGenerateResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/openai/generate';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info OpenAI 图片生成
export const useOpenAIImageGenerate = () =>
  useRequest<OpenAIImageGenerateResponse, OpenAIImageGenerateRequest>(
    {
      url: NodeIPCServerUrl.AIImageOpenAIGenerate,
      method: 'post',
    },
    {
      manual: true,
    },
  );
