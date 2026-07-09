import { getNative } from '../desktopWindow';

export type NetworkInterface = {
  id: string;
  name: string;
  type: 'wired' | 'wireless' | 'other';
  status: 'up' | 'down';
  mac: string;
  isDefault: boolean;
};

type NativeNetworkExports = {
  getNetworkInterfaces?: () => NetworkInterface[];
};

export function getNetworkInterfaces(): NetworkInterface[] {
  const web = getNative() as NativeNetworkExports;
  try {
    const res = web.getNetworkInterfaces?.();
    return Array.isArray(res) ? (res as NetworkInterface[]) : [];
  } catch {
    return [];
  }
}
