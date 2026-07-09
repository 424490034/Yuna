import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { ProjectControlModel } from '../../../nodeServer/store/project/control';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { openAndroid } from '../../../nodeServer/utils/project/basicsOpenOrders/androidStudio';
import { RunBasicsOrder } from './runCmd';

export async function runAndroidStudio({
  projectLocalPath,
  projectId,
}: RunBasicsOrder) {
  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: projectId,
    actionType: EventTrackActionTypes.AndroidStudio,
  });

  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  if (controlConfig.androidStudioPath) {
    openAndroid(controlConfig.androidStudioPath, projectLocalPath);
  }
}
