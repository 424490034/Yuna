import { LogicFuncProps } from '../../../router';
import { ProjectEventTrack } from '../../../store/eventTrack/project';
import { BasicsProject } from '../../../store/project/basicsProject';
import { EventTrackActionTypes } from '../../../types/eventTrack/projectEventTrack';
import { openPowerShellOrder } from '../../../utils/project/basicsOpenOrders/powerShell';
import { OpenBasicsOrderRequest } from './openWeChats';

type OpenPowerShellProps = LogicFuncProps<void, OpenBasicsOrderRequest>;

export default async function (requestData: OpenPowerShellProps) {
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
      actionType: EventTrackActionTypes.PowerShell,
    });

    // info 根据项目id查询详情
    const detail = await BasicsProject.get(projectId);

    openPowerShellOrder(detail.projectLocalPath, order);

    return;
  }

  openPowerShellOrder(projectLocalPath, order);
  return 'success';
}
