import { LogicFuncProps } from '../../router';
import { wlanConnected, WlanNetwork } from '../../../native/wlan';
import { getNetworkInterfaces } from '../../../native/network';

export type WlanConnectionType = 'wired' | 'wireless' | 'unknown';

export type WlanConnectionTypeResponse = {
  type: WlanConnectionType;
  isWireless: boolean;
  iface: string;
  ssid?: string;
};

type WlanConnectionTypeProps = LogicFuncProps<void, WlanConnectionTypeResponse>;

export default async function (
  _props: WlanConnectionTypeProps,
): Promise<WlanConnectionTypeResponse> {
  // Get network interfaces from native module
  const interfaces = getNetworkInterfaces();

  // Find default interface
  const defaultIface = interfaces.find((i) => i.isDefault);

  // Determine target interface (default or first up)
  const target = defaultIface || interfaces.find((i) => i.status === 'up');

  // Determine type
  let type: WlanConnectionType = 'unknown';

  if (target) {
    if (target.type === 'wireless') {
      type = 'wireless';
    } else if (target.type === 'wired') {
      type = 'wired';
    }
  }

  // Heuristic fallback if type is unknown or 'other' but looks like something we know
  if ((type === 'unknown' || (target && target.type === 'other')) && target) {
    const nameLower = target.name.toLowerCase();
    if (
      nameLower.includes('wi-fi') ||
      nameLower.includes('wlan') ||
      nameLower.includes('wireless')
    ) {
      type = 'wireless';
    } else if (
      nameLower.includes('ethernet') ||
      nameLower.includes('lan') ||
      nameLower.startsWith('eth') ||
      nameLower.startsWith('en')
    ) {
      type = 'wired';
    }
  }

  // If wireless, try to fetch SSID via native WLAN connected info
  let ssid: string | undefined = undefined;
  if (type === 'wireless') {
    try {
      const wlanList: WlanNetwork[] = wlanConnected();
      const connected = wlanList.find((n) => n.isConnected);
      if (connected && connected.ssid) {
        ssid = connected.ssid;
      }
    } catch {
      // ignore
    }
  }

  return {
    type,
    isWireless: type === 'wireless',
    iface: target?.name || '',
    ssid,
  };
}
