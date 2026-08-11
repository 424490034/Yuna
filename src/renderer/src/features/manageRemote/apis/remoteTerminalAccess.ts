import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/** 外部终端访问配置 DTO（非敏感字段） */
export type RemoteTerminalAccessConfigDto = {
  enabled: boolean;
  ipWhitelist: string[];
};

/** 查询外部终端访问配置 */
export const useRemoteTerminalAccessQuery = () =>
  useRequest<RemoteTerminalAccessConfigDto>({
    url: NodeIPCServerUrl.RemoteTerminalAccessQuery,
    method: 'post',
  });

/** 更新外部终端访问配置 */
export const useRemoteTerminalAccessUpdate = () =>
  useRequest<RemoteTerminalAccessConfigDto, Partial<RemoteTerminalAccessConfigDto>>(
    {
      url: NodeIPCServerUrl.RemoteTerminalAccessUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );
