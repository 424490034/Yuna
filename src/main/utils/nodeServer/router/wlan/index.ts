import { NodeIPCServerUrl } from '../../consts/router';
import {
  wlanScan,
  wlanConnect,
  wlanDisconnect,
  wlanInfo,
  wlanConnected,
  wlanWatcherStart,
  wlanWatcherStop,
  wlanConnectionType,
  wlanEnabledStatus,
  wlanSetEnabledSrv,
} from '../../server/wlan';

export const wlanRouter = {
  [NodeIPCServerUrl.WlanScan]: wlanScan,
  [NodeIPCServerUrl.WlanConnect]: wlanConnect,
  [NodeIPCServerUrl.WlanDisconnect]: wlanDisconnect,
  [NodeIPCServerUrl.WlanNetworkInfo]: wlanInfo,
  [NodeIPCServerUrl.WlanConnected]: wlanConnected,
  [NodeIPCServerUrl.WlanConnectionType]: wlanConnectionType,
  [NodeIPCServerUrl.WlanWatcherStart]: wlanWatcherStart,
  [NodeIPCServerUrl.WlanWatcherStop]: wlanWatcherStop,
  [NodeIPCServerUrl.WlanEnabled]: wlanEnabledStatus,
  [NodeIPCServerUrl.WlanSetEnabled]: wlanSetEnabledSrv,
};
