import si, { Systeminformation } from 'systeminformation';
import { LogicFuncProps } from '../../../router';
import { StoreCacheManager } from '../../../utils/cacheStore';

type SystemMemoryInfoProps = LogicFuncProps<
  number,
  {
    customConfig?: string;
  }
>;

const timeout = 604800000;

export default async (requestData: SystemMemoryInfoProps) => {
  const {
    requestBody: {
      body: { customConfig },
    },
  } = requestData;

  if (customConfig) {
    const memoryCacheId = `system_memory_${customConfig}`;

    // info 缓存7天
    const cacheData = StoreCacheManager.getCachedData<{
      mem: Systeminformation.MemData;
    }>(memoryCacheId, timeout);

    if (cacheData) {
      return cacheData.mem;
    }

    const customGpu = await si.get({
      mem: customConfig,
    });

    StoreCacheManager.cacheData(memoryCacheId, customGpu);

    return customGpu.mem;
  }

  const memoryCacheId = `system_memory`;

  // info 缓存7天
  const cacheData = StoreCacheManager.getCachedData<Systeminformation.MemData>(
    memoryCacheId,
    timeout,
  );

  if (cacheData) {
    return cacheData;
  }

  const memLayout = await si.mem();

  StoreCacheManager.cacheData(memoryCacheId, memLayout);

  return memLayout;
};
