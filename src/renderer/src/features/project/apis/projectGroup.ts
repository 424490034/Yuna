import {
  CreateProjectGroupRequest,
  EditProjectGroupRequest,
  ProjectGroupDelRequest,
  TopProjectGroupRequest,
} from '../../../../../main/utils/nodeServer/types/project/groupTypes';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 创建项目集
export const useCreateProjectGroup = () =>
  useRequest<{ id: number }, CreateProjectGroupRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupCreate,
      method: 'post',
    },
    { manual: true },
  );

// info 编辑项目集（members 全量覆盖）
export const useEditProjectGroup = () =>
  useRequest<{ ok: boolean }, EditProjectGroupRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupEdit,
      method: 'post',
    },
    { manual: true },
  );

// info 删除项目集（仅解除绑定）
export const useDelProjectGroup = () =>
  useRequest<{ ok: boolean }, ProjectGroupDelRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupDel,
      method: 'post',
    },
    { manual: true },
  );

// info 置顶/取消置顶项目集
export const useTopProjectGroup = () =>
  useRequest<{ ok: boolean }, TopProjectGroupRequest>(
    {
      url: NodeIPCServerUrl.ProjectGroupTop,
      method: 'post',
    },
    { manual: true },
  );
