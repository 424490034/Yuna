import { LogicFuncProps } from '../../router';
import { wlanDisconnect, WlanDisconnectResult } from '../../../native/wlan';

export type WlanDisconnectResponse = WlanDisconnectResult;

type WlanDisconnectProps = LogicFuncProps<void, WlanDisconnectResponse>;

export default async function (_props: WlanDisconnectProps): Promise<WlanDisconnectResponse> {
  return wlanDisconnect();
}

