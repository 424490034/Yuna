import { LogicFuncProps } from '../../router';
import { getDiskUsage, DiskUsageResult } from '../../../native/performance';

export type DiskInfoResponse = DiskUsageResult[];

type DiskInfoProps = LogicFuncProps<void, DiskInfoResponse>;

let cache: DiskInfoResponse | null = null;
let lastTime = 0;
const CACHE_TIME = 800;

export default async function (
  _props: DiskInfoProps,
): Promise<DiskInfoResponse> {
  const now = Date.now();
  if (cache !== null && now - lastTime < CACHE_TIME) {
    return cache;
  }
  cache = getDiskUsage();
  lastTime = now;
  return cache;
}
