import { LogicFuncProps } from '../../router';
import { wlanNetworkInfo, WlanNetwork } from '../../../native/wlan';

export type WlanNetworkInfoRequest = { ssid: string };
export type WlanNetworkInfoResponse = WlanNetwork;

type WlanInfoProps = LogicFuncProps<WlanNetworkInfoRequest, WlanNetworkInfoResponse>;

export default async function (props: WlanInfoProps): Promise<WlanNetworkInfoResponse> {
  const ssid = String(props?.requestBody?.body?.ssid ?? '');
  return wlanNetworkInfo(ssid);
}

