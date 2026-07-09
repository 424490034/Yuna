import { LogicFuncProps } from '../../router';
import { bluetoothEnabled } from '../../../native/bluetooth';

export type BluetoothEnabledResponse = boolean;

type BluetoothEnabledProps = LogicFuncProps<void, BluetoothEnabledResponse>;

export default async function (
  _props: BluetoothEnabledProps,
): Promise<BluetoothEnabledResponse> {
  return bluetoothEnabled();
}
