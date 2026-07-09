import { LogicFuncProps } from '../../router';
import { wlanSetEnabled } from '../../../native/wlan';

export type WlanSetEnabledRequest = { enabled: boolean };
export type WlanSetEnabledResponse = boolean;

type WlanSetEnabledProps = LogicFuncProps<
  WlanSetEnabledRequest,
  WlanSetEnabledResponse
>;

export default async function (
  props: WlanSetEnabledProps,
): Promise<WlanSetEnabledResponse> {
  const enabledRaw = props?.requestBody?.body?.enabled;
  const enabled = enabledRaw === true;
  return wlanSetEnabled(enabled);
}

