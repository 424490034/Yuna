import { ContextMenuOpenProjectOrderRequest } from '../../../../main/utils/nodeServer/server/contextMenu/project/openProjectOrder';
import {
  QueryProjectOrderOptionsRequest,
  QueryProjectOrderOptionsResponse,
} from '../../../../main/utils/nodeServer/server/contextMenu/project/queryOrderOptions';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

export const useQueryProjectOrderOptions = (manual = false) =>
  useRequest<QueryProjectOrderOptionsResponse, QueryProjectOrderOptionsRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuQueryProjectOrderOptions,
      method: 'post',
    },
    {
      manual,
    }
  );

export const useOpenProjectOrder = () =>
  useRequest<void, ContextMenuOpenProjectOrderRequest>(
    {
      url: NodeIPCServerUrl.ContextMenuOpenProjectOrder,
      method: 'post',
    },
    {
      manual: true,
    }
  );
