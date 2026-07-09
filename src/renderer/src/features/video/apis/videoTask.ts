import { VideoTaskRequest } from '../../../../../main/utils/nodeServer/server/video/task/add';
import { EditVideoTaskRequest } from '../../../../../main/utils/nodeServer/server/video/task/edit';
import {
  QueryVideoTaskRequest,
  QueryVideoTaskResponse,
} from '../../../../../main/utils/nodeServer/server/video/task/query';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import { VideoFilterStatus } from '../pages/VideoContent/consts/filterVideo';

// info 获取转码任务
export const useGetVideoTaskList = (status?: VideoFilterStatus) =>
  useRequest<QueryVideoTaskResponse, QueryVideoTaskRequest>({
    url: NodeIPCServerUrl.VideoTaskQuery,
    method: 'post',
    data: {
      status,
    },
  });

// info 新增转码任务
export const useCreateVideoTask = () =>
  useRequest<void, VideoTaskRequest[]>(
    {
      url: NodeIPCServerUrl.VideoTaskAdd,
      method: 'post',
    },
    {
      manual: true,
    },
  );

type DelVideoTaskRequest = {
  id: string;
};

// info 移除转码任务
export const useDelVideoTask = () =>
  useRequest<void, DelVideoTaskRequest>(
    {
      url: NodeIPCServerUrl.VideoTaskDel,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 编辑转码任务
export const useEditVideoTask = () =>
  useRequest<void, EditVideoTaskRequest>(
    {
      url: NodeIPCServerUrl.VideoTaskEdit,
      method: 'post',
    },
    {
      manual: true,
    },
  );
