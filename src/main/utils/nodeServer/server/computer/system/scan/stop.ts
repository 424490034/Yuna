import {
  ScanLocalNetwork,
  ScanLocalNetworkStatusReturn,
} from '../../../../utils/scanLocalNetwork';

export type SystemScanYuanPlatformStopResponse = ScanLocalNetworkStatusReturn;

export default async () => {
  await ScanLocalNetwork.stopScan();
  return 'success';
};
