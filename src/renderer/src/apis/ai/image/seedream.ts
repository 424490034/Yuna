import {
  SeedreamGenerateRequest,
  SeedreamGenerateResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/seedream/generate';
import {
  SeedreamGetTaskRequest,
  SeedreamGetTaskResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/seedream/getTask';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Seedream(即梦) 图片生成
export const useSeedreamGenerate = () =>
  useRequest<SeedreamGenerateResponse, SeedreamGenerateRequest>(
    {
      url: NodeIPCServerUrl.AIImageSeedreamGenerate,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Seedream(即梦) 任务查询
export const useSeedreamGetTask = () =>
  useRequest<SeedreamGetTaskResponse, SeedreamGetTaskRequest>(
    {
      url: NodeIPCServerUrl.AIImageSeedreamGetTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );
