import { ProjectControlEditRequest } from '../../../../../main/utils/nodeServer/server/project/control/edit';
import { ProjectControl } from '../../../../../main/utils/nodeServer/types/project/controlType';
import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

// info 查询全局配置
export const useProjectControl = (manual = false) =>
  useRequest<ProjectControl>(
    {
      url: NodeIPCServerUrl.ProjectControlQuery,
      method: 'post',
    },
    {
      manual,
    }
  );

// info 修改指定全局配置
export const useEditProjectControl = () =>
  useRequest<void, ProjectControlEditRequest>(
    {
      url: NodeIPCServerUrl.ProjectControlEdit,
      method: 'post',
    },
    {
      manual: true,
    }
  );
