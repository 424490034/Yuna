import si, { Systeminformation } from 'systeminformation';
import { LogicFuncProps } from '../../../router';
import { StoreCacheManager } from '../../../utils/cacheStore';

type SystemCpuInfoProps = LogicFuncProps<
  number,
  {
    customConfig?: string;
  }
>;
export default async (requestData: SystemCpuInfoProps) => {
  const {
    requestBody: {
      body: { customConfig },
    },
  } = requestData;
  if (customConfig) {
    const cpuCacheId = `system_cpu_${customConfig}`;

    // info 缓存7天
    const cacheData = StoreCacheManager.getCachedData<{
      cpu: Systeminformation.CpuData;
    }>(cpuCacheId, 604800000);

    if (cacheData) {
      return cacheData.cpu;
    }

    const customCpu = await si.get({
      cpu: customConfig,
    });

    StoreCacheManager.cacheData(cpuCacheId, customCpu);
    return customCpu.cpu;
  }

  const cpuCacheId = `system_cpu`;

  // info 缓存7天
  const cacheData = StoreCacheManager.getCachedData<Systeminformation.CpuData>(
    cpuCacheId,
    604800000,
  );

  if (cacheData) {
    return cacheData;
  }

  const cpu = await si.cpu();

  StoreCacheManager.cacheData(cpuCacheId, cpu);

  return cpu;
};
