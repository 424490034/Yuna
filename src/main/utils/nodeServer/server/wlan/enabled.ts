import { LogicFuncProps } from '../../router';
import { wlanEnabled } from '../../../native/wlan';

export type WlanEnabledResponse = boolean;

type WlanEnabledProps = LogicFuncProps<void, WlanEnabledResponse>;

export default async function (
  _props: WlanEnabledProps,
): Promise<WlanEnabledResponse> {
  return wlanEnabled();
}
