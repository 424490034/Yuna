import {
  MJImagineRequest,
  MJImagineResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/midjourney/imagine';
import {
  MJActionRequest,
  MJActionResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/midjourney/action';
import {
  MJBlendRequest,
  MJBlendResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/midjourney/blend';
import {
  MJDescribeRequest,
  MJDescribeResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/midjourney/describe';
import {
  MJGetTaskRequest,
  MJGetTaskResponse,
} from '../../../../../main/utils/nodeServer/server/ai/image/midjourney/getTask';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info Midjourney Imagine(生图)
export const useMJImagine = () =>
  useRequest<MJImagineResponse, MJImagineRequest>(
    {
      url: NodeIPCServerUrl.AIImageMidjourneyImagine,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Midjourney Action(变换/缩放/重绘)
export const useMJAction = () =>
  useRequest<MJActionResponse, MJActionRequest>(
    {
      url: NodeIPCServerUrl.AIImageMidjourneyAction,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Midjourney Blend(混图)
export const useMJBlend = () =>
  useRequest<MJBlendResponse, MJBlendRequest>(
    {
      url: NodeIPCServerUrl.AIImageMidjourneyBlend,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Midjourney Describe(图生文)
export const useMJDescribe = () =>
  useRequest<MJDescribeResponse, MJDescribeRequest>(
    {
      url: NodeIPCServerUrl.AIImageMidjourneyDescribe,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info Midjourney 任务查询
export const useMJGetTask = () =>
  useRequest<MJGetTaskResponse, MJGetTaskRequest>(
    {
      url: NodeIPCServerUrl.AIImageMidjourneyGetTask,
      method: 'post',
    },
    {
      manual: true,
    },
  );
