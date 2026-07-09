import { LogicFuncProps } from '../../router';
import {
  bluetoothDisconnect,
  BluetoothDisconnectResult,
} from '../../../native/bluetooth';

export type BluetoothDisconnectRequest = { id: string };
export type BluetoothDisconnectResponse = BluetoothDisconnectResult;

type BluetoothDisconnectProps = LogicFuncProps<
  BluetoothDisconnectRequest,
  BluetoothDisconnectResponse
>;

export default async function (
  props: BluetoothDisconnectProps,
): Promise<BluetoothDisconnectResponse> {
  const id = String(props?.requestBody?.body?.id ?? '');
  return bluetoothDisconnect(id);
}
