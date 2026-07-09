import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';
import type {
  TaskbarInfoReq,
  TaskbarInfoResp,
} from '../../../../../main/utils/nodeServer/server/taskbar/info';
import type {
  TaskbarSetAutoHideReq,
  TaskbarSetAutoHideResp,
} from '../../../../../main/utils/nodeServer/server/taskbar/setAutoHide';

export const useTaskbarInfo = () =>
  useRequest<TaskbarInfoResp, TaskbarInfoReq>({
    url: NodeIPCServerUrl.TaskbarInfo,
    method: 'post',
  });

export const useTaskbarSetAutoHide = () =>
  useRequest<TaskbarSetAutoHideResp, TaskbarSetAutoHideReq>(
    {
      url: NodeIPCServerUrl.TaskbarSetAutoHide,
      method: 'post',
    },
    {
      manual: true,
      autoCancel: false,
    },
  );
