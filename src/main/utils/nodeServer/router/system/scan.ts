import { NodeIPCServerUrl } from '../../consts/router';
import SystemScanYuanPlatformInfoFunc from '../../server/computer/system/scan/detail';
import SystemScanYuanPlatformStartFunc from '../../server/computer/system/scan/start';
import SystemScanYuanPlatformStopFunc from '../../server/computer/system/scan/stop';

export default {
  [NodeIPCServerUrl.SystemScanYuanPlatformInfo]: SystemScanYuanPlatformInfoFunc,
  [NodeIPCServerUrl.SystemScanYuanPlatformStart]:
    SystemScanYuanPlatformStartFunc,
  [NodeIPCServerUrl.SystemScanYuanPlatformStop]: SystemScanYuanPlatformStopFunc,
};
