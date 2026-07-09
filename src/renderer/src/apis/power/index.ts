import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 获取电源常亮状态
export const usePowerQuery = (manual: boolean = true) =>
  useRequest<boolean>(
    {
      url: NodeIPCServerUrl.SystemPowerQuery,
      method: 'post',
    },
    {
      manual,
    },
  );

// info 更新电源常亮状态
export const usePowerUpdate = () =>
  useRequest<string, { enable: boolean }>(
    {
      url: NodeIPCServerUrl.SystemPowerUpdate,
      method: 'post',
    },
    {
      manual: true,
    },
  );
