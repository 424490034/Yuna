import { LogicFuncProps } from '../../router';
import {
  getNetworkSpeed,
  NetworkSpeedResult,
} from '../../../native/performance';

export type NetworkInfoResponse = NetworkSpeedResult;

type NetworkInfoProps = LogicFuncProps<void, NetworkInfoResponse>;

let cache: NetworkInfoResponse | null = null;
let lastTime = 0;
const CACHE_TIME = 800;

export default async function (
  _props: NetworkInfoProps,
): Promise<NetworkInfoResponse> {
  const now = Date.now();
  if (cache !== null && now - lastTime < CACHE_TIME) {
    return cache;
  }
  cache = getNetworkSpeed();
  lastTime = now;
  return cache;
}
