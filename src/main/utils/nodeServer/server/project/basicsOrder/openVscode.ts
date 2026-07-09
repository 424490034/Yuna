import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openVscodeOrder } from '../../../utils/project/basicsOpenOrders/vscode';
import { OpenBasicsOrderRequest } from './openWeChats';

type OpenVscodeProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenVscodeProps) {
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
      actionType: EventTrackActionTypes.Vscode,
    });

    // info 根据项目id查询详情
    const detail = await BasicsProject.get(projectId);

    openVscodeOrder(detail.projectLocalPath);

    return;
  }

  openVscodeOrder(projectLocalPath);

  return 'success';
}
