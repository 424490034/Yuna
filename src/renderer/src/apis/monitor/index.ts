import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

export const useMonitorQuery = (manual: boolean = true) =>
  useRequest<boolean>(
    {
      url: NodeIPCServerUrl.SystemMonitorQuery,
      method: 'post',
    },
    {
      manual,
    },
  );

export const useMonitorUpdate = () =>
  useRequest<string, { turnOff: boolean }>(
    {
      url: NodeIPCServerUrl.SystemMonitorUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );
