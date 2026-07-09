import { LogicFuncProps } from '../../router';
import {
  bluetoothDeviceInfo,
  BluetoothDeviceBrief,
} from '../../../native/bluetooth';

export type BluetoothDeviceInfoRequest = { id: string };
export type BluetoothDeviceInfoResponse = BluetoothDeviceBrief;

type BluetoothInfoProps = LogicFuncProps<
  BluetoothDeviceInfoRequest,
  BluetoothDeviceInfoResponse
>;

export default async function (
  props: BluetoothInfoProps,
): Promise<BluetoothDeviceInfoResponse> {
  const id = String(props?.requestBody?.body?.id ?? '');
  return bluetoothDeviceInfo(id);
}
