import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

type MemoryInfoProps = {
  customConfig?: string;
};

// info 获取内存系统配置
export const useGetMemoryInfo = <T>(initConfig?: MemoryInfoProps) =>
  useRequest<T, MemoryInfoProps>({
    url: NodeIPCServerUrl.MemoryInfo,
    method: 'post',
    data: initConfig,
  });
