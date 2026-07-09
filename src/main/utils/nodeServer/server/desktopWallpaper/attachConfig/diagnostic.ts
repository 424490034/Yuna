import { LogicFuncProps } from '../../../router';
import {
  isWallpaperLayerHealthy,
  getRecoveryStats,
  forceRecovery,
  refreshZOrder,
  getExplorerPid,
  isFullScreenApp,
  getPowerStatus,
  getIdleTime,
  getWallpaperPids,
  getAppVolume,
  getAppMute,
} from '../../../../desktopWindow';
import {
  WallpaperDiagnosticRequest,
  WallpaperDiagnosticResponse,
} from '../../../types/desktopWallpaper/wallpaperAttachConfig';
import { monitorManager } from '../../../../desktopWindow/monitorManager';

type WallpaperDiagnosticProps = LogicFuncProps<
  WallpaperDiagnosticResponse,
  WallpaperDiagnosticRequest
>;

// info 壁纸诊断功能
export default async function (
  requestData: WallpaperDiagnosticProps,
): Promise<WallpaperDiagnosticResponse> {
  const {
    requestBody: { body },
  } = requestData;

  switch (body.action) {
    case 'healthCheck':
      return { action: 'healthCheck', data: isWallpaperLayerHealthy() };
    case 'recoveryStats':
      return { action: 'recoveryStats', data: getRecoveryStats() };
    case 'forceRecovery':
      return { action: 'forceRecovery', data: forceRecovery() };
    case 'refreshZOrder':
      return { action: 'refreshZOrder', data: refreshZOrder() };
    case 'explorerPid':
      return { action: 'explorerPid', data: getExplorerPid() };
    case 'fullScreenStatus':
      return { action: 'fullScreenStatus', data: isFullScreenApp() };
    case 'powerStatus':
      return { action: 'powerStatus', data: getPowerStatus() };
    case 'idleTime':
      return { action: 'idleTime', data: getIdleTime() };
    case 'activePauseReasons':
      return {
        action: 'activePauseReasons',
        data: [...monitorManager.getActiveReasons()],
      };
    case 'volumeStatus': {
      const pids = getWallpaperPids();
      const volumes = pids.map((pid) => getAppVolume(pid));
      const mutes = pids.map((pid) => getAppMute(pid));
      return { action: 'volumeStatus', data: { pids, volumes, mutes } };
    }
    default:
      throw new Error(`未知的诊断操作: ${body.action}`);
  }
}
