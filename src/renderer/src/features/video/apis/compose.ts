import {
  ComposeTask,
  ComposeTaskConfig,
} from '../../../../../main/utils/nodeServer/types/video/compose';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import { VideoTaskStatus } from '../../../../../main/utils/nodeServer/types/video/taskStatus';

export const useGetComposeConfig = () =>
  useRequest<ComposeTaskConfig>({
    url: NodeIPCServerUrl.VideoComposeConfigQuery,
    method: 'post',
  });

export const useEditComposeConfig = () =>
  useRequest<ComposeTaskConfig, Partial<ComposeTaskConfig>>(
    {
      url: NodeIPCServerUrl.VideoComposeConfigEdit,
      method: 'post',
    },
    { manual: true },
  );

export type ComposeTaskQueryRequest = { status?: VideoTaskStatus };
export type ComposeTaskQueryResponse = { list: ComposeTask[]; total: number };

export const useComposeTaskQuery = () =>
  useRequest<ComposeTaskQueryResponse, ComposeTaskQueryRequest>({
    url: NodeIPCServerUrl.VideoComposeTaskQuery,
    method: 'post',
  });

export const useComposeTaskAdd = () =>
  useRequest<
    string,
    Omit<
      ComposeTask,
      'id' | 'status' | 'statusDict' | 'createTime' | 'updateTime'
    >[]
  >(
    {
      url: NodeIPCServerUrl.VideoComposeTaskAdd,
      method: 'post',
    },
    { manual: true },
  );

export const useComposeTaskEdit = () =>
  useRequest<string, Partial<Omit<ComposeTask, 'id'>> & { id: string }>(
    {
      url: NodeIPCServerUrl.VideoComposeTaskEdit,
      method: 'post',
    },
    { manual: true },
  );

export const useComposeTaskDel = () =>
  useRequest<string, { id: string }>(
    {
      url: NodeIPCServerUrl.VideoComposeTaskDel,
      method: 'post',
    },
    { manual: true },
  );

export const useComposeStart = () =>
  useRequest<{ uuid: string }, { id: string }>(
    {
      url: NodeIPCServerUrl.VideoComposeStart,
      method: 'post',
    },
    { manual: true },
  );

export const useComposeProgressQuery = () =>
  useRequest<
    { uuid: string; progress: number; status: VideoTaskStatus },
    { uuid: string }
  >(
    {
      url: NodeIPCServerUrl.VideoComposeProgressQuery,
      method: 'post',
    },
    { manual: true },
  );
