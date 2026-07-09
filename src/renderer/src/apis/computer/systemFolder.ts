import { SystemFolderPathResponse } from '../../../../main/utils/nodeServer/server/computer/system/folderPath';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 获取系统默认路径
export const useSystemFolderPaths = () =>
  useRequest<SystemFolderPathResponse, void>({
    url: NodeIPCServerUrl.SystemFolderPaths,
    method: 'post',
  });
