import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openCursorOrder } from '../../../utils/project/basicsOpenOrders/cursor';
import { OpenBasicsOrderRequest } from './openWeChats';

type OpenCursorProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenCursorProps) {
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
      actionType: EventTrackActionTypes.Cursor,
    });

    // info 根据项目id查询详情
    const detail = await BasicsProject.get(projectId);

    openCursorOrder(detail.projectLocalPath);

    return;
  }

  openCursorOrder(projectLocalPath);

  return 'success';
}
