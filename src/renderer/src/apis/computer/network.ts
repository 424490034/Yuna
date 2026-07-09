import { SystemInformationNetwork } from '../../consts/componter/network';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

type NetworkProps = {
  customConfig?: string;
};

// info 获取网络配置
export const useGetNetworkInfo = (initConfig?: NetworkProps) =>
  useRequest<SystemInformationNetwork, NetworkProps>({
    url: NodeIPCServerUrl.NetworkInfo,
    method: 'post',
    data: initConfig,
  });
