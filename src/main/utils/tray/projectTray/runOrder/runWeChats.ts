import { ProjectEventTrack } from '../../../nodeServer/store/eventTrack/project';
import { ProjectControlModel } from '../../../nodeServer/store/project/control';
import { EventTrackActionTypes } from '../../../nodeServer/types/eventTrack/projectEventTrack';
import { openWeChatOrder } from '../../../nodeServer/utils/project/basicsOpenOrders/weChat';
import { RunBasicsOrder } from './runCmd';

export async function runWeChats({ projectLocalPath, projectId }: RunBasicsOrder) {
  // info 进行数据埋点
  await ProjectEventTrack.add({
    projectId: projectId,
    actionType: EventTrackActionTypes.WeChats,
  });

  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  if (controlConfig.weChatInstallPath) {
    openWeChatOrder(controlConfig.weChatInstallPath, projectLocalPath);
    return 'success';
  }
}
