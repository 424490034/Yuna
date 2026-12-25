import si from 'systeminformation';
import { getCachedSystemInfo } from '../systemInfoCache';

export default async () => {
  const battery = await getCachedSystemInfo({
    key: 'computer:battery',
    ttlMs: 10 * 60 * 1000,
    loader: () => si.battery(),
  });

  return battery;
};
