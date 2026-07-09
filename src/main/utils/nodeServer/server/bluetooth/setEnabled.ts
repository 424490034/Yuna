import { LogicFuncProps } from '../../router';
import { bluetoothSetEnabled } from '../../../native/bluetooth';

export type BluetoothSetEnabledRequest = { enabled: boolean };
export type BluetoothSetEnabledResponse = boolean;

type BluetoothSetEnabledProps = LogicFuncProps<
  BluetoothSetEnabledRequest,
  BluetoothSetEnabledResponse
>;

export default async function (
  props: BluetoothSetEnabledProps,
): Promise<BluetoothSetEnabledResponse> {
  const enabledRaw = props?.requestBody?.body?.enabled;
  const enabled = enabledRaw === true;
  return bluetoothSetEnabled(enabled);
}
