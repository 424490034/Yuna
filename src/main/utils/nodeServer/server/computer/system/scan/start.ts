import { LogicFuncProps } from '../../../../router';
import {
  ScannerOptions,
  ScanLocalNetwork,
} from '../../../../utils/scanLocalNetwork';

type SystemScanYuanPlatformStartRequest = {
  ip: string;
  options?: ScannerOptions;
};

type SystemScanYuanPlatformStartProps = LogicFuncProps<
  void,
  SystemScanYuanPlatformStartRequest
>;

export default async (props: SystemScanYuanPlatformStartProps) => {
  const {
    requestBody: {
      body: { ip, options },
    },
  } = props;

  const statusData = await ScanLocalNetwork.getStatus();

  if (statusData.isScanning) {
    await ScanLocalNetwork.stopScan();
  }

  await ScanLocalNetwork.start(ip, options);
  return 'success';
};
