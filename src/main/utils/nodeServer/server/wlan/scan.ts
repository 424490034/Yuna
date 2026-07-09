import { LogicFuncProps } from '../../router';
import { wlanScan, WlanScanResult, WlanScanMode } from '../../../native/wlan';

export type WlanScanResponse = WlanScanResult;

export type WlanScanRequest = { mode?: WlanScanMode };

type WlanScanProps = LogicFuncProps<WlanScanRequest, WlanScanResponse>;

export default async function (
  props: WlanScanProps,
): Promise<WlanScanResponse> {
  const rawMode = String(props?.requestBody?.body?.mode ?? 'aggregate');
  const mode: WlanScanMode = rawMode === 'raw' ? 'raw' : 'aggregate';
  return wlanScan(mode);
}
