import { NodeIPCServerUrl } from '../../consts/router';
import {
  bluetoothScan,
  bluetoothConnect,
  bluetoothDisconnect,
  bluetoothInfo,
  bluetoothConnected,
  bluetoothWatcherStart,
  bluetoothWatcherStop,
  bluetoothEnabledStatus,
  bluetoothSetEnabledSrv,
} from '../../server/bluetooth';

export const bluetoothRouter = {
  [NodeIPCServerUrl.BluetoothScan]: bluetoothScan,
  [NodeIPCServerUrl.BluetoothConnect]: bluetoothConnect,
  [NodeIPCServerUrl.BluetoothDisconnect]: bluetoothDisconnect,
  [NodeIPCServerUrl.BluetoothDeviceInfo]: bluetoothInfo,
  [NodeIPCServerUrl.BluetoothConnected]: bluetoothConnected,
  [NodeIPCServerUrl.BluetoothWatcherStart]: bluetoothWatcherStart,
  [NodeIPCServerUrl.BluetoothWatcherStop]: bluetoothWatcherStop,
  [NodeIPCServerUrl.BluetoothEnabled]: bluetoothEnabledStatus,
  [NodeIPCServerUrl.BluetoothSetEnabled]: bluetoothSetEnabledSrv,
};
