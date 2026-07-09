import {
  FluxGenerateRequest,
  FluxGenerateResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/flux/generate';
import {
  FluxGetTaskRequest,
  FluxGetTaskResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/flux/getTask';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Flux 图片生成
export const useFluxGenerate = () =>
  useRequest<FluxGenerateResponse, FluxGenerateRequest>(
    {
      url: NodeIPCServerUrl.AIImageFluxGenerate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Flux 任务查询
export const useFluxGetTask = () =>
  useRequest<FluxGetTaskResponse, FluxGetTaskRequest>(
    {
      url: NodeIPCServerUrl.AIImageFluxGetTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );
