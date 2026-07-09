import {
  WlanConnectRequest,
  WlanConnectResponse,
} from '../../../../main/utils/nodeServer/server/wlan/connect';
import { WlanConnectedResponse } from '../../../../main/utils/nodeServer/server/wlan/connected';
import { WlanConnectionTypeResponse } from '../../../../main/utils/nodeServer/server/wlan/connectionType';
import { WlanDisconnectResponse } from '../../../../main/utils/nodeServer/server/wlan/disconnect';
import { WlanEnabledResponse } from '../../../../main/utils/nodeServer/server/wlan/enabled';
import {
  WlanNetworkInfoRequest,
  WlanNetworkInfoResponse,
} from '../../../../main/utils/nodeServer/server/wlan/info';
import {
  WlanScanRequest,
  WlanScanResponse,
} from '../../../../main/utils/nodeServer/server/wlan/scan';
import { WlanSetEnabledResponse } from '../../../../main/utils/nodeServer/server/wlan/setEnabled';
import { WlanSetEnabledRequest } from '../../../../main/utils/nodeServer/server/wlan/setEnabled';
import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// 扫描wifi设备（自动或手动触发）
export const useWLANScan = (manual: boolean = false) =>
  useRequest<WlanScanResponse, WlanScanRequest>(
    {
      url: NodeIPCServerUrl.WlanScan,
      method: 'post',
    },
    {
      manual,
    },
  );

// 连接wifi设备（手动触发，需传入 { id }）
export const useWLANConnect = () =>
  useRequest<WlanConnectResponse, WlanConnectRequest>(
    {
      url: NodeIPCServerUrl.WlanConnect,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 断开wifi设备（手动触发，需传入 { id }）
export const useWLANDisconnect = () =>
  useRequest<WlanDisconnectResponse>(
    {
      url: NodeIPCServerUrl.WlanDisconnect,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// 获取设备详情（手动触发，需传入 { id }）
export const useWLANDeviceInfo = () =>
  useRequest<WlanNetworkInfoResponse, WlanNetworkInfoRequest>(
    {
      url: NodeIPCServerUrl.WlanNetworkInfo,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 获取设备连接状态（手动触发，需传入 { id }）
export const useWLANConnected = () =>
  useRequest<WlanConnectedResponse>(
    {
      url: NodeIPCServerUrl.WlanConnected,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 获取设备连接类型
export const useWLANConnectionType = () =>
  useRequest<WlanConnectionTypeResponse>(
    {
      url: NodeIPCServerUrl.WlanConnectionType,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 开启/关闭wifi（手动触发，需传入 { enabled: true/false }）
export const useWLANSetEnabled = () =>
  useRequest<WlanSetEnabledResponse, WlanSetEnabledRequest>(
    {
      url: NodeIPCServerUrl.WlanSetEnabled,
      method: 'post',
    },
    {
      manual: true,
    },
  );

// info 获取是否开启wifi（手动触发）
export const useWLANEnabledStatus = () =>
  useRequest<WlanEnabledResponse>(
    {
      url: NodeIPCServerUrl.WlanEnabled,
      method: 'post',
    },
    {
      manual: true,
    },
  );
