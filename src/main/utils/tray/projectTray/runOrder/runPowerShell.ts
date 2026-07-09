import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { openPowerShellOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/powerShell';
import { RunBasicsOrder } from './runCmd';

export async function runPowerShell({ projectLocalPath, projectId }: RunBasicsOrder) {
  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: projectId,
    actionType: EventTrackActionTypes.PowerShell,
  });

  openPowerShellOrder(projectLocalPath);
}
