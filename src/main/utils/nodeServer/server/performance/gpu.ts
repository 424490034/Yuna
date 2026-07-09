import { LogicFuncProps } from '../../router';
import { getGpuUsage, GpuUsageResult } from '../../../native/performance';

export type GpuInfoResponse = GpuUsageResult[];

type GpuInfoProps = LogicFuncProps<void, GpuInfoResponse>;

let cache: GpuInfoResponse | null = null;
let lastTime = 0;
const CACHE_TIME = 800;

export default async function (_props: GpuInfoProps): Promise<GpuInfoResponse> {
  const now = Date.now();
  if (cache !== null && now - lastTime < CACHE_TIME) {
    return cache;
  }
  cache = getGpuUsage();
  lastTime = now;
  return cache;
}
