import {
  SoraGenerateRequest,
  SoraGenerateResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/sora/generate';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Sora 视频生成
export const useSoraGenerate = () =>
  useRequest<SoraGenerateResponse, SoraGenerateRequest>(
    {
      url: NodeIPCServerUrl.AIVideoSoraGenerate,
      method: 'post',
    },
    {
      manual: true,
    },
  );
