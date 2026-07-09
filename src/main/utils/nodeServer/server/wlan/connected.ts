import { LogicFuncProps } from '../../router';
import { wlanConnected, WlanNetwork } from '../../../native/wlan';

export type WlanConnectedResponse = WlanNetwork[];

type WlanConnectedProps = LogicFuncProps<void, WlanConnectedResponse>;

export default async function (
  _props: WlanConnectedProps,
): Promise<WlanConnectedResponse> {
  // Native call is synchronous; keep API async
  return wlanConnected();
}

