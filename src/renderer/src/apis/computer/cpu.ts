import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

type CpuInfoProps = {
  customConfig?: string;
};

// info 获取cpu系统配置
export const useGetCpuInfo = <T>(initConfig: CpuInfoProps) =>
  useRequest<T, CpuInfoProps>({
    url: NodeIPCServerUrl.CpuInfo,
    method: 'post',
    data: initConfig,
  });
