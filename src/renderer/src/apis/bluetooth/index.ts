import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

import type { BluetoothScanResponse } from '../../../../main/utils/nodeServer/server/bluetooth/scan';
import type {
  BluetoothConnectRequest,
  BluetoothConnectResponse,
} from '../../../../main/utils/nodeServer/server/bluetooth/connect';
import type {
  BluetoothDisconnectRequest,
  BluetoothDisconnectResponse,
} from '../../../../main/utils/nodeServer/server/bluetooth/disconnect';
import type {
  BluetoothDeviceInfoRequest,
  BluetoothDeviceInfoResponse,
} from '../../../../main/utils/nodeServer/server/bluetooth/info';
import { BluetoothConnectedResponse } from '../../../../main/utils/nodeServer/server/bluetooth/connected';
import { BluetoothSetEnabledResponse } from '../../../../main/utils/nodeServer/server/bluetooth/setEnabled';
import { BluetoothSetEnabledRequest } from '../../../../main/utils/nodeServer/server/bluetooth/setEnabled';
import { BluetoothEnabledResponse } from '../../../../main/utils/nodeServer/server/bluetooth/enabled';

// 扫描蓝牙设备（自动或手动触发）
export const useBluetoothScan = (manual: boolean = false) =>
  useRequest<BluetoothScanResponse>(
    {
      url: NodeIPCServerUrl.BluetoothScan,
      method: 'post',
    },
    {
      manual,
    },
  );

// 连接蓝牙设备（手动触发，需传入 { id }）
export const useBluetoothConnect = () =>
  useRequest<BluetoothConnectResponse, BluetoothConnectRequest>(
    {
      url: NodeIPCServerUrl.BluetoothConnect,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 断开蓝牙设备（手动触发，需传入 { id }）
export const useBluetoothDisconnect = () =>
  useRequest<BluetoothDisconnectResponse, BluetoothDisconnectRequest>(
    {
      url: NodeIPCServerUrl.BluetoothDisconnect,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 获取设备详情（手动触发，需传入 { id }）
export const useBluetoothDeviceInfo = () =>
  useRequest<BluetoothDeviceInfoResponse, BluetoothDeviceInfoRequest>(
    {
      url: NodeIPCServerUrl.BluetoothDeviceInfo,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 获取当前连接的蓝牙设备
export const useBluetoothConnected = (manual: boolean = false) =>
  useRequest<BluetoothConnectedResponse>(
    {
      url: NodeIPCServerUrl.BluetoothConnected,
      method: 'post',
    },
    {
      manual,
    },
  );

// info 开启/关闭蓝牙（手动触发，需传入 { enabled: true/false }）
export const useBluetoothSetEnabled = () =>
  useRequest<BluetoothSetEnabledResponse, BluetoothSetEnabledRequest>(
    {
      url: NodeIPCServerUrl.BluetoothSetEnabled,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 获取是否开启/关闭蓝牙（手动触发）
export const useBluetoothEnabledStatus = (manual = false) =>
  useRequest<BluetoothEnabledResponse>(
    {
      url: NodeIPCServerUrl.BluetoothEnabled,
      method: 'post',
    },
    {
      manual,
    },
  );
