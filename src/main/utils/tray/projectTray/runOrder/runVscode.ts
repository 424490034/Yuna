import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { openVscodeOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/vscode';
import { RunBasicsOrder } from './runCmd';

export async function runVscode({ projectLocalPath, projectId }: RunBasicsOrder) {
  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: projectId,
    actionType: EventTrackActionTypes.Vscode,
  });

  openVscodeOrder(projectLocalPath);
}
