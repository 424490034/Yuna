import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { ProjectControlModel } from '../../../nodeServer/store/project/control';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { openIdeaOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/idea';
import { RunBasicsOrder } from './runCmd';

export async function runIdea({ projectLocalPath, projectId }: RunBasicsOrder) {
  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: projectId,
    actionType: EventTrackActionTypes.Idea,
  });

  if (controlConfig.ideaPath) {
    openIdeaOrder(controlConfig.ideaPath, projectLocalPath);
  }
}
