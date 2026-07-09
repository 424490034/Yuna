import { QuerySystemGlobalControlResponse } from '../../../../main/utils/nodeServer/server/systemGlobalControl/queryControl';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 查询软件全局配置
export const useQuerySystemGlobal = () =>
  useRequest<QuerySystemGlobalControlResponse, void>(
    {
      url: NodeIPCServerUrl.SystemGlobalQuery,
      method: 'post',
    },
    {
      manual: true,
    }
  );
