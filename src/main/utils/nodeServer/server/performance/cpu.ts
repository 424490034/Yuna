import { LogicFuncProps } from '../../router';
import { getCpuUsage, CpuUsageResult } from '../../../native/performance';

export type CpuInfoResponse = CpuUsageResult;

type CpuInfoProps = LogicFuncProps<void, CpuInfoResponse>;

let cache: CpuInfoResponse | null = null;
let lastTime = 0;
// 缓存时间 800ms, 避免多个渲染进程同时请求导致频繁调用native
const CACHE_TIME = 800;

export default async function (_props: CpuInfoProps): Promise<CpuInfoResponse> {
  const now = Date.now();
  if (cache !== null && now - lastTime < CACHE_TIME) {
    return cache;
  }
  cache = getCpuUsage();
  lastTime = now;
  return cache;
}
