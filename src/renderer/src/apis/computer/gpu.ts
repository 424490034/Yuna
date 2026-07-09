import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

type GpuInfoProps = {
  customConfig?: string;
};

// info 获取gpu系统配置
export const useGetGpuInfo = <T>(initConfig?: GpuInfoProps) =>
  useRequest<T, GpuInfoProps>({
    url: NodeIPCServerUrl.GpuInfo,
    method: 'post',
    data: initConfig,
  });
