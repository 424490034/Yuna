import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openTraeOrder } from '../../../utils/project/basicsOpenOrders/trae';
import { OpenBasicsOrderRequest } from './openWeChats';

type OpenTraeProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenTraeProps) {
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
      actionType: EventTrackActionTypes.Trae,
    });

    // info 根据项目id查询详情
    const detail = await BasicsProject.get(projectId);

    openTraeOrder(detail.projectLocalPath);

    return;
  }

  openTraeOrder(projectLocalPath);

  return 'success';
}
