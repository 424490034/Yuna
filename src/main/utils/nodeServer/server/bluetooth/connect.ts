import { LogicFuncProps } from '../../router';
import { bluetoothConnect, BluetoothConnectResult } from '../../../native/bluetooth';

export type BluetoothConnectRequest = { id: string };
export type BluetoothConnectResponse = BluetoothConnectResult;

type BluetoothConnectProps = LogicFuncProps<BluetoothConnectRequest, BluetoothConnectResponse>;

export default async function (props: BluetoothConnectProps): Promise<BluetoothConnectResponse> {
  const id = String(props?.requestBody?.body?.id ?? '');
  return bluetoothConnect(id);
}
