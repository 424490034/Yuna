import si, { Systeminformation } from 'systeminformation';
import { LogicFuncProps } from '../../../router';
import { StoreCacheManager } from '../../../utils/cacheStore';

type SystemGpuInfoProps = LogicFuncProps<
  number,
  {
    customConfig?: string;
  }
>;

const timeout = 604800000;

export default async (requestData: SystemGpuInfoProps) => {
  const {
    requestBody: {
      body: { customConfig },
    },
  } = requestData;

  if (customConfig) {
    const gpuCacheId = `system_gpu_${customConfig}`;

    // info 缓存7天
    const cacheData = StoreCacheManager.getCachedData<{
      graphics: Systeminformation.GraphicsData;
    }>(gpuCacheId, timeout);

    if (cacheData) {
      return cacheData.graphics;
    }

    const customGpu = await si.get({
      graphics: customConfig,
    });

    StoreCacheManager.cacheData(gpuCacheId, customGpu);

    return customGpu.graphics;
  }

  const gpuCacheId = `system_gpu`;

  // info 缓存7天
  const cacheData =
    StoreCacheManager.getCachedData<Systeminformation.GraphicsData>(
      gpuCacheId,
      timeout,
    );

  if (cacheData) {
    return cacheData;
  }

  const gpu = await si.graphics();

  StoreCacheManager.cacheData(gpuCacheId, gpu);

  return gpu;
};
