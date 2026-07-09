import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectControlModel } from '../../../store/project/control';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openAndroid } from '../../../utils/project/basicsOpenOrders/androidStudio';
import { OpenBasicsOrderRequest } from './openWeChats';

type OpenAndroidStudioProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenAndroidStudioProps) {
  const {
    requestBody: {
      body: { projectLocalPath, projectId },
    },
  } = requestData;

  // info 判断id 并 埋点
  if (projectId) {
    // info 进行数据埋点
    await ProjectEventTrack.add({
      projectId: projectId,
      actionType: EventTrackActionTypes.AndroidStudio,
    });
  }

  // info 拿取配置
  const controlConfig = ProjectControlModel.query();

  if (controlConfig.androidStudioPath) {
    if (projectId) {
      // info 根据项目id查询详情
      const detail = await BasicsProject.get(projectId);

      openAndroid(controlConfig.androidStudioPath, detail.projectLocalPath);

      return;
    }

    openAndroid(controlConfig.androidStudioPath, projectLocalPath);
    return 'success';
  } else {
    throw '需要配置Android Studio安装路径';
  }
}
