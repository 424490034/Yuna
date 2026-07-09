import { LogicFuncProps } from '../../../router';
import { CreateProjectRequest } from '../../../types/project/createTypes';
// info 数据模型
import { BasicsProject } from '../../../store/project/basicsProject';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { refreshTrayRegister } from '../../../../tray';

type CreateProjectProps = LogicFuncProps<void, CreateProjectRequest>;

export default async function (requestData: CreateProjectProps) {
  const {
    requestBody: {
      body: { ...rest },
    },
  } = requestData;

  // info 数据添加
  const model = await BasicsProject.add(rest);

  // info 添加埋点
  await ProjectEventTrack.add({
    projectId: model.id,
    actionType: EventTrackActionTypes.Create,
  });

  // info 进行tray刷新
  if (rest.isTray) {
    refreshTrayRegister();
  }
  return 'success';
}
