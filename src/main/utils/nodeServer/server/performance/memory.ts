import { LogicFuncProps } from '../../router';
import { getMemoryUsage, MemoryUsageResult } from '../../../native/performance';

export type MemoryInfoResponse = MemoryUsageResult;

type MemoryInfoProps = LogicFuncProps<void, MemoryInfoResponse>;

let cache: MemoryInfoResponse | null = null;
let lastTime = 0;
const CACHE_TIME = 800;

export default async function (
  _props: MemoryInfoProps,
): Promise<MemoryInfoResponse> {
  const now = Date.now();
  if (cache !== null && now - lastTime < CACHE_TIME) {
    return cache;
  }
  cache = getMemoryUsage();
  lastTime = now;
  return cache;
}
