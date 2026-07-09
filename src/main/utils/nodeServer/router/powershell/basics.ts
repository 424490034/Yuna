import PowerShellStartFunc from '../../server/powerShell/start';
import PowerShellStopFunc from '../../server/powerShell/stop';
import PowerShellNextFunc from '../../server/powerShell/next';
import PowerShellPrevFunc from '../../server/powerShell/prev';
import PowerShellGotoFunc from '../../server/powerShell/goto';
import PowerShellGetCurrentFunc from '../../server/powerShell/getCurrent';
import { NodeIPCServerUrl } from '../../consts/router';

export default {
  // info PowerShell模块
  [NodeIPCServerUrl.PowerShellStart]: PowerShellStartFunc,
  [NodeIPCServerUrl.PowerShellStop]: PowerShellStopFunc,
  [NodeIPCServerUrl.PowerShellNext]: PowerShellNextFunc,
  [NodeIPCServerUrl.PowerShellPrev]: PowerShellPrevFunc,
  [NodeIPCServerUrl.PowerShellGoto]: PowerShellGotoFunc,
  [NodeIPCServerUrl.PowerShellGetCurrent]: PowerShellGetCurrentFunc,
};
