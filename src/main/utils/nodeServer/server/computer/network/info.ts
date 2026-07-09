import si, { Systeminformation } from 'systeminformation';
import { LogicFuncProps } from '../../../router';
import { StoreCacheManager } from '../../../utils/cacheStore';

type SystemCpuInfoProps = LogicFuncProps<
  number,
  {
    customConfig?: string;
  }
>;

const timeout = 3600000;

export default async (requestData: SystemCpuInfoProps) => {
  const {
    requestBody: {
      body: { customConfig },
    },
  } = requestData;
  if (customConfig) {
    const networkCacheId = `system_gpu_${customConfig}`;

    // info 缓存1小时
    const cacheData = StoreCacheManager.getCachedData<{
      networkInterfaces: Systeminformation.NetworkInterfacesData[];
    }>(networkCacheId, timeout);

    if (cacheData) {
      return cacheData.networkInterfaces;
    }

    const network = await si.get({
      networkInterfaces: customConfig,
    });

    StoreCacheManager.cacheData(networkCacheId, network);

    return network.networkInterfaces;
  }
  const networkCacheId = `system_network`;

  // info 缓存1小时
  const cacheData = StoreCacheManager.getCachedData<
    Systeminformation.NetworkInterfacesData[]
  >(networkCacheId, timeout);

  if (cacheData) {
    return cacheData;
  }

  const network = await si.networkInterfaces();

  StoreCacheManager.cacheData(networkCacheId, network);

  return network;
};
