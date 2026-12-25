import si from 'systeminformation';
import { getCachedSystemInfo } from '../systemInfoCache';

export default async () => {
  const system = await getCachedSystemInfo({
    key: 'computer:system',
    ttlMs: 10 * 60 * 1000,
    loader: () => si.system(),
  });

  return system;
};
