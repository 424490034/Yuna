import {
  ScanLocalNetwork,
  ScanLocalNetworkStatusReturn,
} from '../../../../utils/scanLocalNetwork';

export type SystemScanYuanPlatformDetailResponse = ScanLocalNetworkStatusReturn;

export default async (): Promise<ScanLocalNetworkStatusReturn> => {
  return await ScanLocalNetwork.getStatus();
};
