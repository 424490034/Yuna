import { OpenDeskAppRequest } from '../../../../main/utils/nodeServer/server/contextMenu/desktopApp/open';
import { OpenExplorerRequest } from '../../../../main/utils/nodeServer/server/contextMenu/desktopApp/openExplorer';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import { request } from '../../utils/request';

export const useOpenDeskApp = () =>
  useRequest<void, OpenDeskAppRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenDesktopApp,
      method: 'post',
    },
    {
      manual: true,
    }
  );

export const openDeskAppRequest = (data: OpenDeskAppRequest) => {
  return request({
    url: NodeIPCServerUrl.ContextMenuOpenDesktopApp,
    method: 'post',
    data,
  });
};

export type { OpenExplorerRequest };

export const useOpenDeskAppExplore = () =>
  useRequest<void, OpenExplorerRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenDesktopExplorer,
      method: 'post',
    },
    {
      manual: true,
    }
  );
