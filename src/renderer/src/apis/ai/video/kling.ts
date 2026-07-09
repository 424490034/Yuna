import {
  KlingText2VideoRequest,
  KlingText2VideoResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/kling/text2video';
import {
  KlingImage2VideoRequest,
  KlingImage2VideoResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/kling/image2video';
import {
  KlingGetTaskRequest,
  KlingGetTaskResponse,
} from '../../../../../main/utils/nodeServer/server/ai/video/kling/getTask';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Kling(可灵) 文生视频
export const useKlingText2Video = () =>
  useRequest<KlingText2VideoResponse, KlingText2VideoRequest>(
    {
      url: NodeIPCServerUrl.AIVideoKlingText2Video,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Kling(可灵) 图生视频
export const useKlingImage2Video = () =>
  useRequest<KlingImage2VideoResponse, KlingImage2VideoRequest>(
    {
      url: NodeIPCServerUrl.AIVideoKlingImage2Video,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Kling(可灵) 任务查询
export const useKlingGetTask = () =>
  useRequest<KlingGetTaskResponse, KlingGetTaskRequest>(
    {
      url: NodeIPCServerUrl.AIVideoKlingGetTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );
