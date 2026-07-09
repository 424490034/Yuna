import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openCmdOrder } from '../../../utils/project/basicsOpenOrders/cmd';
import { OpenBasicsOrderRequest } from './openWeChats';

type OpenCmdProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenCmdProps) {
  const {
    requestBody: {
      body: { projectLocalPath, projectId, order },
    },
  } = requestData;

  // info 判断id 并 埋点
  if (projectId) {
    // info 进行数据埋点
    await ProjectEventTrack.add({
      projectId: projectId,
      actionType: EventTrackActionTypes.Cmd,
    });

    // info 根据项目id查询详情
    const detail = await BasicsProject.get(projectId);

    openCmdOrder(detail.projectLocalPath, order);

    return;
  }

  openCmdOrder(projectLocalPath, order);
  return 'success';
}
