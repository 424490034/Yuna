import { LogicFuncProps } from '../../router';
import { wlanConnect, WlanConnectOptions, WlanConnectResult } from '../../../native/wlan';

export type WlanConnectRequest = WlanConnectOptions;
export type WlanConnectResponse = WlanConnectResult;

type WlanConnectProps = LogicFuncProps<WlanConnectRequest, WlanConnectResponse>;

export default async function (props: WlanConnectProps): Promise<WlanConnectResponse> {
  const body = (props?.requestBody?.body ?? {}) as Partial<WlanConnectOptions>;
  const ssid = String(body.ssid ?? '');
  const password = body.password ? String(body.password) : undefined;
  const autoConnect = body.autoConnect ?? true;
  return wlanConnect({ ssid, password, autoConnect });
}

