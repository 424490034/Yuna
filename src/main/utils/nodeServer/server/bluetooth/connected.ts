import { LogicFuncProps } from '../../router';
import {
  bluetoothConnected,
  BluetoothDeviceBrief,
} from '../../../native/bluetooth';

export type BluetoothConnectedResponse = BluetoothDeviceBrief[];

type BluetoothConnectedProps = LogicFuncProps<void, BluetoothConnectedResponse>;

export default async function (
  _props: BluetoothConnectedProps,
): Promise<BluetoothConnectedResponse> {
  // Native call is synchronous; keep API async
  return bluetoothConnected();
}
