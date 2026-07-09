import {
  VeoGenerateRequest,
  VeoGenerateResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/veo/generate';
import {
  VeoGetTaskRequest,
  VeoGetTaskResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/veo/getTask';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Veo 视频生成
export const useVeoGenerate = () =>
  useRequest<VeoGenerateResponse, VeoGenerateRequest>(
    {
      url: NodeIPCServerUrl.AIVideoVeoGenerate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Veo 任务查询
export const useVeoGetTask = () =>
  useRequest<VeoGetTaskResponse, VeoGetTaskRequest>(
    {
      url: NodeIPCServerUrl.AIVideoVeoGetTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );
