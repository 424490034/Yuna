import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { openCmdOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/cmd';

export type RunBasicsOrder = {
  projectLocalPath: string;
  projectId: number;
};

export async function runCmd({ projectLocalPath, projectId }: RunBasicsOrder) {
  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: projectId,
    actionType: EventTrackActionTypes.Cmd,
  });

  openCmdOrder(projectLocalPath);
}
