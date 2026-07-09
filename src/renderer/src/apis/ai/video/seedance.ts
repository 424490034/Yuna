import {
  SeedanceGenerateRequest,
  SeedanceGenerateResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/seedance/generate';
import {
  SeedanceGetTaskRequest,
  SeedanceGetTaskResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/seedance/getTask';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Seedance(即梦/豆包) 视频生成
export const useSeedanceGenerate = () =>
  useRequest<SeedanceGenerateResponse, SeedanceGenerateRequest>(
    {
      url: NodeIPCServerUrl.AIVideoSeedanceGenerate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Seedance(即梦/豆包) 任务查询
export const useSeedanceGetTask = () =>
  useRequest<SeedanceGetTaskResponse, SeedanceGetTaskRequest>(
    {
      url: NodeIPCServerUrl.AIVideoSeedanceGetTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );
