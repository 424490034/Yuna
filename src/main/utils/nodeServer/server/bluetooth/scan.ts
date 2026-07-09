import { LogicFuncProps } from '../../router';
import { bluetoothScan, BluetoothScanResult } from '../../../native/bluetooth';

export type BluetoothScanResponse = BluetoothScanResult;

type BluetoothScanProps = LogicFuncProps<void, BluetoothScanResponse>;

export default async function (_props: BluetoothScanProps): Promise<BluetoothScanResponse> {
  // Native scan is synchronous; keep API async
  return bluetoothScan();
}
